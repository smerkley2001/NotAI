begin;

-- Printful Catalog product 71, color Black, verified against the US catalog.
-- Source: https://api.printful.com/products/71 and /products/71/sizes?unit=inches
-- These are retail prices from the storefront. Preserve later merchant edits on replay.
insert into public.product_variants (
  sku, product_name, color_key, size_key, currency, price_minor, active,
  fulfillment_provider, provider_variant_id, measurements, fit_notes
)
select 'BC3001-BLK-' || v.size_key, 'Bella+Canvas 3001 Unisex Staple T-Shirt',
       'black', v.size_key, 'USD', 2799, true, 'Printful', v.catalog_variant_id,
       jsonb_build_object('Chest width (in)', v.chest_width, 'Length (in)', v.length),
       'Printful allows for up to 2 inches of variation in garment measurements.'
from (values
    ('XS', '9527', 16.5, 27),
    ('S', '4016', 18, 28),
    ('M', '4017', 20, 29),
    ('L', '4018', 22, 30),
    ('XL', '4019', 24, 31),
    ('2XL', '4020', 26, 32)
) as v(size_key, catalog_variant_id, chest_width, length)
on conflict (sku) do nothing;

-- Keep the supplier mapping that belonged to the purchased variant alongside its size and price.
-- Editing a catalog entry later must not redirect an existing order to a different shirt.
create or replace function notai_private.prepare_order(p_auth_user uuid,p_revision uuid,p_variant uuid,p_quantity integer,p_shipping_minor bigint,p_referral text,p_key uuid,p_gift text default null,p_use_credit boolean default false) returns jsonb language plpgsql security definer set search_path='' as $$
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
   'product_name',v.product_name,'sku',v.sku,'color',v.color_key,'size',v.size_key,
   'fulfillment_provider',nullif(v.fulfillment_provider,''),'provider_variant_id',nullif(v.provider_variant_id,'')
 )),notai_private.personalization(r)) returning id into item_id;
 if gift.id is not null then update public.orders set gift_invitation_id=gift.id where id=o.id;update public.gift_invitations set status='buying' where id=gift.id;end if;
 insert into public.shirts(order_item_id,user_id,wearer_id,unit_number) select item_id,owner_id,gift.recipient_id,n from generate_series(1,p_quantity) n;
 select s.* into source from public.shirts s join public.order_items i on i.id=s.order_item_id join public.orders so on so.id=i.order_id join public.profiles sp on sp.id=coalesce(s.wearer_id,s.user_id) where s.qr_token=p_referral and s.qr_state='active' and so.payment_status='paid' and sp.archived_at is null and coalesce(s.wearer_id,s.user_id)<>owner_id and (gift.recipient_id is null or coalesce(s.wearer_id,s.user_id)<>gift.recipient_id);
 if source.id is not null and gift.id is null then insert into public.referral_attributions(order_id,buyer_id,referrer_id,source_shirt_id,currency) values(o.id,owner_id,coalesce(source.wearer_id,source.user_id),source.id,o.currency);end if;
 return to_jsonb(o);
end $$;

commit;
