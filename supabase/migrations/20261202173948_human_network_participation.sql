-- A person's introduction stays stable across purchases, credit adjustments and returns.
create table notai_private.network_people (
  profile_id uuid primary key references public.profiles(id),
  branch_key uuid not null unique default gen_random_uuid(),
  parent_id uuid references notai_private.network_people(profile_id),
  check (parent_id is distinct from profile_id)
);
create index network_people_children on notai_private.network_people(parent_id, branch_key);
alter table notai_private.network_people enable row level security;
revoke all on notai_private.network_people from public, anon, authenticated;

create function notai_private.record_introduction(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare buyer uuid; recipient uuid; source_wearer uuid;
begin
  select o.user_id,g.recipient_id into buyer,recipient
  from public.orders o left join public.gift_invitations g on g.id=o.gift_invitation_id
  where o.id=p_order;
  if buyer is null then return; end if;
  if recipient is not null then
    insert into notai_private.network_people(profile_id) values (recipient) on conflict do nothing;
    return;
  end if;
  select referrer_id into source_wearer from public.referral_attributions
  where order_id=p_order and qualified_at is not null and referrer_id<>buyer;
  -- Establish the parent first. A root or an existing parent can never be reparented into a cycle.
  if source_wearer is not null then
    insert into notai_private.network_people(profile_id) values (source_wearer) on conflict do nothing;
  end if;
  insert into notai_private.network_people(profile_id,parent_id) values (buyer,source_wearer) on conflict do nothing;
end $$;

create function notai_private.on_network_payment() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform notai_private.record_introduction(new.order_id);
  return new;
end $$;
create trigger network_after_payment after insert on public.payment_events
for each row when (new.provider='stripe' and new.event_type='paid' and new.processing_status='processed')
execute function notai_private.on_network_payment();

do $$
declare payment record;
begin
  for payment in select order_id,min(coalesce(processed_at,received_at)) as first_paid from public.payment_events
    where provider='stripe' and event_type='paid' and processing_status='processed'
    group by order_id order by first_paid,order_id loop
    perform notai_private.record_introduction(payment.order_id);
  end loop;
end $$;

create function notai_private.network_branch(p_branch uuid, p_after uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=notai_private.current_profile(); parent_profile uuid:=viewer; upstream jsonb; children jsonb; next_key uuid;
begin
  if p_branch is not null then
    -- Walk toward the viewer through public profiles only. Guessed keys disclose no branches.
    with recursive ancestors(profile_id,parent_id) as (
      select n.profile_id,n.parent_id from notai_private.network_people n join public.profiles p on p.id=n.profile_id
      where n.branch_key=p_branch and p.network_visibility='public' and p.archived_at is null
      union all
      select n.profile_id,n.parent_id from ancestors a join notai_private.network_people n on n.profile_id=a.parent_id
      join public.profiles p on p.id=n.profile_id where a.parent_id<>viewer and p.network_visibility='public' and p.archived_at is null
    )
    select n.profile_id into parent_profile from notai_private.network_people n
    where n.branch_key=p_branch and exists(select from ancestors where parent_id=viewer);
  else
    select jsonb_build_object('handle',case when p.network_visibility='public' and p.archived_at is null then p.handle end)
    into upstream from notai_private.network_people n join public.profiles p on p.id=n.parent_id where n.profile_id=viewer;
  end if;

  with page as (
    select n.profile_id,n.branch_key,p.handle,p.network_visibility='public' and p.archived_at is null as visible
    from notai_private.network_people n join public.profiles p on p.id=n.profile_id
    where n.parent_id=parent_profile and (p_after is null or n.branch_key>p_after)
    order by n.branch_key limit 25
  ), shown as (select * from page order by branch_key limit 24)
  select coalesce((select jsonb_agg(jsonb_build_object(
    'handle',case when visible then handle end,
    'branch',case when visible and exists(select from notai_private.network_people c where c.parent_id=shown.profile_id) then branch_key end
  ) order by branch_key) from shown),'[]'::jsonb),
  case when (select count(*) from page)>24 then (select branch_key from shown order by branch_key desc limit 1) end
  into children,next_key;
  return jsonb_build_object('inspired_by',upstream,'children',children,'next',next_key);
end $$;
create function public.network_branch(p_branch uuid default null,p_after uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$ select notai_private.network_branch(p_branch,p_after) $$;

-- Preserve the old read contract for cached clients, with one entry per person.
create or replace function notai_private.my_network() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=notai_private.current_profile();
begin
  return (with recursive people as (
    select n.profile_id,n.branch_key,1 as depth from notai_private.network_people n where n.parent_id=viewer
    union all select n.profile_id,n.branch_key,a.depth+1 from people a
    join public.profiles parent on parent.id=a.profile_id and parent.network_visibility='public' and parent.archived_at is null
    join notai_private.network_people n on n.parent_id=a.profile_id where a.depth<3
  ) select coalesce(jsonb_agg(jsonb_build_object('connection',a.branch_key,'depth',a.depth,
    'handle',case when p.network_visibility='public' and p.archived_at is null then p.handle end)
    order by a.depth,a.branch_key),'[]'::jsonb) from people a join public.profiles p on p.id=a.profile_id);
end $$;

-- Referrals and unfinished designs belong to the account even before its profile is saved.
create table notai_private.shirt_continuations (
  account_id uuid primary key references auth.users(id) on delete cascade,
  source_shirt_id uuid references public.shirts(id) on delete set null,
  scanned_at timestamptz,
  draft_key uuid,
  draft jsonb,
  draft_at timestamptz,
  saved_design_id uuid references public.designs(id) on delete set null,
  preferred_size text
);
alter table notai_private.shirt_continuations enable row level security;
revoke all on notai_private.shirt_continuations from public,anon,authenticated;

create function notai_private.referral_shirt(p_token text,p_account uuid) returns uuid
language sql stable security invoker set search_path='' as $$
  select s.id from public.shirts s join public.order_items i on i.id=s.order_item_id
  join public.orders o on o.id=i.order_id join public.profiles p on p.id=coalesce(s.wearer_id,s.user_id)
  where s.qr_token=p_token and s.qr_state='active' and o.payment_status in ('paid','partially_refunded')
    and p.archived_at is null and p.auth_user_id is distinct from p_account
$$;

-- All signup metadata is an untrusted hint. Derive both the wearer and the reward on the server.
create function notai_private.stage_shirt(p_account uuid,p_state jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare source_id uuid; scan_time timestamptz; idea jsonb:=p_state->'draft'; idea_key uuid; idea_time timestamptz;
begin
  if p_account is null or jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>6000 then return; end if;
  if p_state->>'token' ~ '^[a-f0-9]{32}$' and p_state->>'scanned_at' ~ '^[0-9]{13}$' then
    scan_time:=least(now(),to_timestamp((p_state->>'scanned_at')::bigint/1000.0));
    if scan_time>now()-interval '30 days' then
      source_id:=notai_private.referral_shirt(p_state->>'token',p_account);
      if source_id is not null then
        insert into notai_private.shirt_continuations(account_id,source_shirt_id,scanned_at) values(p_account,source_id,scan_time)
        on conflict(account_id) do update set source_shirt_id=excluded.source_shirt_id,scanned_at=excluded.scanned_at
        where shirt_continuations.scanned_at is null or shirt_continuations.scanned_at<excluded.scanned_at;
      end if;
    end if;
  end if;
  if jsonb_typeof(idea)='object' and jsonb_typeof(idea->'design')='object' and length(btrim(idea->>'name')) between 1 and 120
     and idea->>'key' ~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' and octet_length(idea::text)<=3500 then
    idea_key:=(idea->>'key')::uuid;
    idea_time:=case when idea->>'at' ~ '^[0-9]{13}$' then least(now(),to_timestamp((idea->>'at')::bigint/1000.0)) else now() end;
    if idea_time<=now()-interval '30 days' then return; end if;
    insert into notai_private.shirt_continuations(account_id,draft_key,draft,draft_at,preferred_size)
    values(p_account,idea_key,jsonb_build_object('name',idea->>'name','design',idea->'design'),idea_time,
      case when idea->>'size' in ('XS','S','M','L','XL','2XL') then idea->>'size' end)
    on conflict(account_id) do update set draft_key=excluded.draft_key,draft=excluded.draft,draft_at=excluded.draft_at,
      preferred_size=excluded.preferred_size,saved_design_id=null
    where shirt_continuations.draft_key is distinct from excluded.draft_key
      and (shirt_continuations.draft_at is null or excluded.draft_at>=shirt_continuations.draft_at);
  end if;
end $$;

create function notai_private.signup_shirt() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (to_jsonb(new)->'raw_user_meta_data') ? 'notai_resume' then
    if new.is_anonymous is false then
      perform notai_private.stage_shirt(new.id,new.raw_user_meta_data->'notai_resume');
    end if;
    -- Keep the private design out of subsequent auth responses and session tokens.
    update auth.users set raw_user_meta_data=raw_user_meta_data-'notai_resume' where id=new.id;
  end if;
  return new;
end $$;
create trigger notai_signup_shirt after insert on auth.users for each row execute function notai_private.signup_shirt();

create function notai_private.remember_my_shirt(p_state jsonb) returns void language plpgsql security definer set search_path='' as $$
declare account uuid:=(select auth.uid());
begin
  if not exists(select from auth.users u where u.id=account and u.is_anonymous is false) then
    raise exception 'Sign in to continue' using errcode='42501';
  end if;
  perform notai_private.stage_shirt(account,p_state);
end $$;
create function public.remember_my_shirt(p_state jsonb) returns void language sql security invoker set search_path='' as $$
  select notai_private.remember_my_shirt(p_state)
$$;

create function notai_private.resume_my_shirt() returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=notai_private.current_profile(); account uuid:=(select auth.uid()); c notai_private.shirt_continuations; saved jsonb;
begin
  select * into c from notai_private.shirt_continuations where account_id=account for update;
  if not found then return null; end if;
  if c.draft is not null and c.draft_at>now()-interval '30 days' then
    begin
      saved:=notai_private.save_design(null,0,c.draft->>'name',c.draft->'design');
      c.saved_design_id:=(saved->>'design_id')::uuid;
    exception when raise_exception then
      -- Invalid guest input cannot block a confirmed customer from finishing a profile.
      c.saved_design_id:=null;
    end;
    update notai_private.shirt_continuations set draft=null,saved_design_id=c.saved_design_id where account_id=account;
  end if;
  if c.saved_design_id is not null and c.draft_at>now()-interval '30 days'
     and exists(select from public.designs where id=c.saved_design_id and user_id=owner_id and archived_at is null) then
    return jsonb_build_object('design_id',c.saved_design_id,'size',c.preferred_size);
  end if;
  if c.scanned_at>now()-interval '30 days' then return jsonb_build_object('start',true); end if;
  return null;
end $$;
create function public.resume_my_shirt() returns jsonb language sql security invoker set search_path='' as $$
  select notai_private.resume_my_shirt()
$$;

revoke all on function notai_private.record_introduction(uuid),notai_private.on_network_payment(),
  notai_private.referral_shirt(text,uuid),notai_private.stage_shirt(uuid,jsonb),notai_private.signup_shirt(),
  notai_private.network_branch(uuid,uuid),notai_private.remember_my_shirt(jsonb),notai_private.resume_my_shirt(),
  public.network_branch(uuid,uuid),public.remember_my_shirt(jsonb),public.resume_my_shirt() from public,anon,authenticated;
grant execute on function notai_private.network_branch(uuid,uuid),notai_private.remember_my_shirt(jsonb),notai_private.resume_my_shirt(),
  public.network_branch(uuid,uuid),public.remember_my_shirt(jsonb),public.resume_my_shirt() to authenticated;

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
 -- Older clients send a token. Current clients bind their scan to the account before checkout.
 select s.* into source from public.shirts s where s.id=notai_private.referral_shirt(coalesce(p_referral,(
   select held.qr_token from notai_private.shirt_continuations c join public.shirts held on held.id=c.source_shirt_id
   where c.account_id=p_auth_user and c.scanned_at>now()-interval '30 days'
 )),p_auth_user);
 if source.id is not null and gift.id is null then insert into public.referral_attributions(order_id,buyer_id,referrer_id,source_shirt_id,currency) values(o.id,owner_id,coalesce(source.wearer_id,source.user_id),source.id,o.currency);end if;
 return to_jsonb(o);
end $$;

create or replace function notai_private.process_payment(p_event text,p_order uuid,p_kind text,p_reference text,p_intent text,p_amount bigint,p_tax bigint,p_currency text,p_shipping jsonb) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders;a public.referral_attributions;earned public.credit_ledger;begin
 if p_kind not in ('paid','refund','expired') or p_event is null or length(p_event)>200 then raise exception 'Unsupported payment event';end if;
 select * into o from public.orders where id=p_order for update;if o.id is null then raise exception 'Order not found';end if;
 if exists(select 1 from public.payment_events where provider='stripe' and provider_event_id=p_event) then return;end if;
 if p_currency is distinct from o.currency or p_amount is null or p_amount<0 then raise exception 'Payment mismatch';end if;
 if p_kind='paid' then
  if p_reference is distinct from o.stripe_session_id or p_intent is null or p_tax is null or p_tax<0 or p_amount<>o.subtotal_minor+o.shipping_minor+p_tax-o.credit_minor or jsonb_typeof(p_shipping) is distinct from 'object' or p_shipping='{}' then raise exception 'Paid amount, shipping or session mismatch';end if;
  if o.payment_status in ('pending','failed') then
   perform pg_advisory_xact_lock(hashtextextended(o.user_id::text,0));
   if o.credit_minor>0 then insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,idempotency_key) values(o.user_id,o.currency,-o.credit_minor,'spend',o.id,'credit-spend:'||o.id::text) on conflict(idempotency_key) do nothing;end if;
   update public.orders set payment_status='paid',stripe_payment_intent=p_intent,tax_minor=p_tax,total_minor=p_amount,shipping_address=p_shipping,updated_at=now() where id=o.id;
   if o.gift_invitation_id is not null then update public.gift_invitations set status='paid' where id=o.gift_invitation_id;end if;
   update public.shirts set qr_state='active' where order_item_id in(select id from public.order_items where order_id=o.id);
   select * into a from public.referral_attributions where order_id=o.id for update;
   if a.id is not null and a.status='pending' and not exists(
     select from public.shirts s join public.profiles p on p.id=coalesce(s.wearer_id,s.user_id)
     where s.id=a.source_shirt_id and s.qr_state='active' and p.id=a.referrer_id and p.archived_at is null for share of s
   ) then
    update public.referral_attributions set status='rejected' where id=a.id;
   elsif a.id is not null and a.status='pending' then
    update public.referral_attributions set status='qualified',qualified_at=now() where id=a.id;
    insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,attribution_id,idempotency_key) values(a.referrer_id,a.currency,a.reward_minor,'earn',o.id,a.id,'referral:'||a.id::text) on conflict(idempotency_key) do nothing;
    insert into public.network_edges(attribution_id) values(a.id) on conflict(attribution_id) do nothing;
   end if;
  end if;
 elsif p_kind='refund' then
  if p_intent is distinct from o.stripe_payment_intent or o.payment_status not in ('paid','partially_refunded','refunded') or p_amount>o.total_minor then raise exception 'Refund mismatch';end if;
  if p_amount>o.refunded_minor then
   update public.orders set refunded_minor=p_amount,payment_status=case when p_amount=o.total_minor then 'refunded' else 'partially_refunded' end,updated_at=now() where id=o.id;
   if p_amount=o.total_minor and o.credit_minor>0 then insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,idempotency_key) values(o.user_id,o.currency,o.credit_minor,'refund',o.id,'credit-return:'||o.id::text) on conflict(idempotency_key) do nothing;end if;
   if p_amount=o.total_minor then update public.shirts set qr_state='disabled' where order_item_id in(select id from public.order_items where order_id=o.id);end if;
   select * into a from public.referral_attributions where order_id=o.id for update;
   if a.id is not null and a.status='qualified' then
    select * into earned from public.credit_ledger where attribution_id=a.id and kind='earn';
    if earned.id is not null then insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,attribution_id,reverses_entry_id,idempotency_key) values(a.referrer_id,a.currency,-earned.amount_minor,'reversal',o.id,a.id,earned.id,'refund-referral:'||a.id::text) on conflict(idempotency_key) do nothing;end if;
    update public.referral_attributions set status='reversed' where id=a.id;update public.network_edges set hidden_at=now() where attribution_id=a.id;
   end if;
  end if;
 elsif p_kind='expired' then
  if p_reference is distinct from o.stripe_session_id then raise exception 'Session mismatch';end if;
  update public.orders set payment_status='failed',updated_at=now() where id=o.id and payment_status='pending';
  if o.gift_invitation_id is not null and o.payment_status='pending' then update public.gift_invitations set status='submitted' where id=o.gift_invitation_id;end if;
  update public.referral_attributions set status='rejected' where order_id=o.id and status='pending';
 end if;
 insert into public.payment_events(order_id,provider,provider_event_id,payment_reference,event_type,amount_minor,currency,processing_status,processed_at) values(o.id,'stripe',p_event,p_reference,p_kind,p_amount,p_currency,'processed',now());
end $$;
