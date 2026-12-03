begin;
alter table public.product_variants add column provider_product_id integer not null default 71 check(provider_product_id in (71,12,438));
alter table public.product_variants add column catalog_image_url text;
alter table public.product_variants add column supplier_cost_minor bigint check(supplier_cost_minor>=0);
alter table public.product_variants add column supplier_checked_at timestamptz;
alter table public.occasions drop constraint occasions_garment_colors_check;
alter table public.occasions add constraint occasions_garment_colors_check check(jsonb_typeof(garment_colors)='array' and jsonb_array_length(garment_colors) between 1 and 8 and garment_colors <@ '["black","white","charcoal","navy","red","royal","sport-grey","forest-green"]');
CREATE OR REPLACE FUNCTION notai_private.save_design(p_design_id uuid, p_expected_revision integer, p_name text, p_design jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid; target_id uuid; current_revision integer; new_revision uuid;
begin
 owner_id:=notai_private.current_profile();
 if p_name is null or length(btrim(p_name)) not between 1 and 120 then raise exception 'Name must be 1–120 characters'; end if;
 if jsonb_typeof(p_design) is distinct from 'object'
 or jsonb_typeof(p_design->'line1') is distinct from 'string' or p_design->>'line1' is null or length(p_design->>'line1')>32
 or jsonb_typeof(p_design->'line2') is distinct from 'string' or p_design->>'line2' is null or length(p_design->>'line2')>32
 or p_design->>'icon_key' is null or p_design->>'icon_key' not in ('soccer','volleyball','basketball','guitar','art','paw','books','star','heart','gaming','tree')
 or p_design->>'font_key' is null or p_design->>'font_key' not in ('modern','classic','tech-mono','friendly','clean')
 or p_design->>'shirt_color' is null or p_design->>'shirt_color' not in ('charcoal','black','navy','white','red','royal','sport-grey','forest-green')
 or p_design->>'accent_color' is null or p_design->>'accent_color' !~ '^#[0-9A-Fa-f]{6}$'
 then raise exception 'Invalid personalization'; end if;
 if p_design_id is null then
  if p_expected_revision is distinct from 0 then raise exception 'New design must start at revision 0'; end if;
  insert into public.designs(user_id,name) values(owner_id,btrim(p_name)) returning id into target_id;
  current_revision:=0;
 else
  select id into target_id from public.designs where id=p_design_id and user_id=owner_id and archived_at is null for update;
  if target_id is null then raise exception 'Design not found' using errcode='42501'; end if;
  select coalesce(max(revision_number),0) into current_revision from public.design_revisions where design_id=target_id;
  if p_expected_revision is distinct from current_revision then raise exception 'Design changed in another tab; reload or save a copy' using errcode='40001'; end if;
  update public.designs set name=btrim(p_name),updated_at=now() where id=target_id;
 end if;
 insert into public.design_revisions(design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color,format_version,layout,occasion)
 values(target_id,owner_id,current_revision+1,p_design->>'line1',p_design->>'line2',p_design->>'icon_key',p_design->>'font_key',p_design->>'accent_color',p_design->>'shirt_color',1,'{}',notai_private.occasion_snapshot(p_design))
 returning id into new_revision;
 return jsonb_build_object('design_id',target_id,'revision_id',new_revision,'revision_number',current_revision+1);
end $function$
;
CREATE OR REPLACE FUNCTION notai_private.prepare_order(p_auth_user uuid, p_revision uuid, p_variant uuid, p_quantity integer, p_shipping_minor bigint, p_referral text, p_key uuid, p_gift text DEFAULT NULL::text, p_use_credit boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid;v public.product_variants;r public.design_revisions;o public.orders;item_id uuid;source public.shirts;gift public.gift_invitations;available_credit bigint:=0;credit_used bigint:=0;begin
 select p.id into owner_id from public.profiles p join auth.users u on u.id=p.auth_user_id where u.id=p_auth_user and u.is_anonymous is false and p.archived_at is null;
 if owner_id is null then raise exception 'Registered account required' using errcode='42501';end if;
 if p_quantity is null or p_quantity not between 1 and 10 or p_shipping_minor is null or p_shipping_minor<0 or p_shipping_minor>100000 or p_key is null then raise exception 'Invalid order';end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 select * into o from public.orders where user_id=owner_id and idempotency_key=p_key::text;
 if found then
  if not exists(select 1 from public.order_items where order_id=o.id and revision_id=p_revision and variant_id=p_variant and quantity=p_quantity) then raise exception 'Request key already used';end if;
  return to_jsonb(o);
 end if;
 if (select count(*) from public.orders where user_id=owner_id and created_at>now()-interval '1 hour')>=10 then raise exception 'Order rate limit reached';end if;
 select * into v from public.product_variants where id=p_variant and active;
 select * into r from public.design_revisions where id=p_revision and user_id=owner_id;
 if v.id is null or r.id is null or v.currency<>'USD' or v.color_key<>r.shirt_color then raise exception 'Choose an available matching variant and your own saved revision';end if;
 if p_gift is not null then
 select * into gift from public.gift_invitations where token=p_gift and user_id=owner_id and status='submitted' for update;
 if gift.id is null or gift.variant_id<>v.id or p_quantity<>1 or notai_private.personalization(r) is distinct from (select notai_private.personalization(gr) from public.design_revisions gr where gr.id=gift.revision_id) then raise exception 'Gift selection mismatch';end if;
 end if;
 if p_use_credit then
 select coalesce(sum(amount_minor),0) into available_credit from public.credit_ledger where user_id=owner_id and currency=v.currency;
 available_credit:=available_credit-(select coalesce(sum(credit_minor),0) from public.orders where user_id=owner_id and currency=v.currency and payment_status='pending');
 credit_used:=greatest(0,least(available_credit,v.price_minor*p_quantity,greatest(0,v.price_minor*p_quantity+p_shipping_minor-50)));
 end if;
 insert into public.orders(user_id,idempotency_key,currency,subtotal_minor,shipping_minor,credit_minor,total_minor,contact_email,shipping_address)
 select owner_id,p_key::text,v.currency,v.price_minor*p_quantity,p_shipping_minor,credit_used,v.price_minor*p_quantity+p_shipping_minor-credit_used,u.email,'{}' from auth.users u where u.id=p_auth_user returning * into o;
 insert into public.order_items(order_id,user_id,revision_id,variant_id,quantity,unit_price_minor,product_snapshot,personalization_snapshot)
 values(o.id,owner_id,r.id,v.id,p_quantity,v.price_minor,jsonb_strip_nulls(jsonb_build_object(
   'provider_product_id',v.provider_product_id,'product_name',v.product_name,'sku',v.sku,'color',v.color_key,'size',v.size_key,
   'fulfillment_provider',nullif(v.fulfillment_provider,''),'provider_variant_id',nullif(v.provider_variant_id,'')
 )),notai_private.personalization(r)) returning id into item_id;
 if gift.id is not null then update public.orders set gift_invitation_id=gift.id where id=o.id;update public.gift_invitations set status='buying' where id=gift.id;end if;
 insert into public.shirts(order_item_id,user_id,wearer_id,unit_number) select item_id,owner_id,gift.recipient_id,n from generate_series(1,p_quantity) n;
 -- Older clients send a token. Current clients bind their scan to the account before checkout.
 select s.* into source from public.shirts s where s.id=notai_private.referral_shirt(coalesce(p_referral,(
   select held.qr_token from notai_private.shirt_continuations c join public.shirts held on held.id=c.source_shirt_id
   where c.account_id=p_auth_user and c.scanned_at>now()-interval '30 days'
 )),p_auth_user);
 if source.id is not null and gift.id is null then insert into public.referral_attributions(order_id,buyer_id,referrer_id,source_shirt_id,currency) values(o.id,owner_id,coalesce(source.wearer_id,source.user_id),source.id,o.currency);end if;
 return to_jsonb(o);
end $function$
;
commit;

