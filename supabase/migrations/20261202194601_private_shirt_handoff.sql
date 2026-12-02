-- An attribution records who wore the shirt at checkout, including after a later gift.
-- Keep the source and referrer referentially valid and validate their relationship at reservation.
alter table public.referral_attributions
  add constraint attribution_source_shirt foreign key(source_shirt_id) references public.shirts(id),
  add constraint attribution_referrer_profile foreign key(referrer_id) references public.profiles(id);
alter table public.referral_attributions drop constraint referral_shirt_owner;
create function notai_private.check_attribution_wearer() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.shirts where id=new.source_shirt_id and effective_owner_id=new.referrer_id for share)
 then raise exception 'Referral wearer does not match the shirt';end if;
 return new;
end $$;
create trigger check_attribution_wearer before insert or update of source_shirt_id,referrer_id on public.referral_attributions
 for each row execute function notai_private.check_attribution_wearer();
revoke all on function notai_private.check_attribution_wearer() from public,anon,authenticated;

create table notai_private.shirt_handoffs(
 shirt_id uuid primary key references public.shirts(id), issuer uuid not null references public.profiles(id),
 token_hash bytea not null unique, expires_at timestamptz not null
);
alter table notai_private.shirt_handoffs enable row level security;
revoke all on notai_private.shirt_handoffs from public,anon,authenticated;
create function notai_private.manage_handoff(p_shirt uuid,p_cancel boolean) returns text language plpgsql security definer set search_path='' as $$
declare who uuid:=notai_private.current_profile(); secret text;
begin
 if not exists(select from public.shirts s join public.order_items i on i.id=s.order_item_id join public.orders o on o.id=i.order_id
 where s.id=p_shirt and s.user_id=who and s.wearer_id is null and s.qr_state='active' and o.payment_status='paid' and o.gift_invitation_id is null for update of s)
 then raise exception 'This shirt is unavailable for handoff.';end if;
 delete from notai_private.shirt_handoffs where shirt_id=p_shirt;
 if p_cancel then return null;end if;
 secret:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
 insert into notai_private.shirt_handoffs values(p_shirt,who,sha256(convert_to(secret,'UTF8')),now()+interval '7 days');
 return secret;
end $$;
create function notai_private.claim_handoff(p_token text) returns uuid language plpgsql security definer set search_path='' as $$
declare who uuid:=notai_private.current_profile(); target uuid; handoff notai_private.shirt_handoffs;
begin
 if p_token !~ '^[a-f0-9]{64}$' or p_token is null then raise exception 'Invalid handoff.';end if;
 select shirt_id into target from notai_private.shirt_handoffs where token_hash=sha256(convert_to(p_token,'UTF8'));
 -- Use the same lock order as issuance. Read the token again after obtaining the shirt lock.
 perform from public.shirts where id=target for update;
 select * into handoff from notai_private.shirt_handoffs where shirt_id=target and expires_at>now() and token_hash=sha256(convert_to(p_token,'UTF8')) for update;
 if not found or handoff.issuer=who then raise exception 'This handoff is unavailable for this account.';end if;
 update public.shirts s set wearer_id=who,story='',story_public=false,design_public=false
 from public.order_items i join public.orders o on o.id=i.order_id
 where s.id=target and i.id=s.order_item_id and s.user_id=handoff.issuer and s.wearer_id is null and s.qr_state='active' and o.payment_status='paid' and o.gift_invitation_id is null;
 if not found then raise exception 'This shirt is unavailable.';end if;
 delete from notai_private.shirt_handoffs where shirt_id=target;
 insert into notai_private.network_people(profile_id) values(who) on conflict do nothing;
 return target;
end $$;
create function public.manage_shirt_handoff(p_shirt uuid,p_cancel boolean default false) returns text language sql security invoker set search_path='' as $$
 select notai_private.manage_handoff(p_shirt,p_cancel)
$$;
create function public.claim_shirt_handoff(p_token text) returns uuid language sql security invoker set search_path='' as $$
 select notai_private.claim_handoff(p_token)
$$;
revoke all on function public.manage_shirt_handoff(uuid,boolean),public.claim_shirt_handoff(text),notai_private.manage_handoff(uuid,boolean),notai_private.claim_handoff(text) from public,anon,authenticated;
grant execute on function public.manage_shirt_handoff(uuid,boolean),public.claim_shirt_handoff(text),notai_private.manage_handoff(uuid,boolean),notai_private.claim_handoff(text) to authenticated;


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
     select from public.shirts s join public.profiles p on p.id=a.referrer_id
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

-- The buyer keeps order and shipment access. Only the wearer can read private shirt settings.
alter policy own_rows on public.shirts using (wearer_id is null and user_id in (select id from public.profiles where auth_user_id=(select auth.uid())));
