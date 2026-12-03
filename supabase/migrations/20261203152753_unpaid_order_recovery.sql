begin;
alter table public.orders add column checkout_generation integer not null default 0,
  add column checkout_reopened_at timestamptz;
-- Changes to a provider session are serialized with checkout creation and payment webhooks.
create function notai_private.change_unpaid_checkout(p_order uuid,p_auth_user uuid,p_session text,p_generation integer,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders; available bigint;
begin
  select o1.* into o from public.orders o1 join public.profiles p on p.id=o1.user_id
    where o1.id=p_order and p.auth_user_id=p_auth_user and p.archived_at is null for update of o1;
  if o.id is null or p_action is null or p_action not in ('cancel','renew') then raise exception 'Order unavailable';end if;
  if p_action='cancel' and o.fulfillment_status='cancelled' and o.payment_status='failed' then return to_jsonb(o);end if;
  if o.payment_status not in ('pending','failed') or o.fulfillment_status<>'unfulfilled' or o.stripe_payment_intent is not null
    or o.stripe_session_id is distinct from p_session or o.checkout_generation is distinct from p_generation
    or o.checkout_lease_until>now()
    or (o.payment_status='pending' and o.checkout_session_requested and p_session is null)
    or exists(select from public.shipments where order_id=o.id)
    then raise exception 'Order changed. Refresh its payment status and try again.';end if;
  if p_action='cancel' then
    if o.gift_invitation_id is not null and o.payment_status='pending' then
      update public.gift_invitations set status='submitted' where id=o.gift_invitation_id and status='buying';
    end if;
    update public.referral_attributions set status='rejected' where order_id=o.id and status='pending';
    update public.shirts set qr_state='disabled' where qr_state='pending'
      and order_item_id in(select id from public.order_items where order_id=o.id);
    update public.orders set payment_status='failed',fulfillment_status='cancelled',updated_at=now(),
      checkout_attempt_id=null,checkout_lease_until=null where id=o.id returning * into o;
    insert into public.order_events(order_id,event_type,details) values(o.id,'unpaid_order_cancelled','{}');
  else
    if p_session is null and o.payment_status<>'failed' then raise exception 'Checkout already open';end if;
    if o.payment_status='failed' then
      perform pg_advisory_xact_lock(hashtextextended(o.user_id::text,0));
      if o.credit_minor>0 then
        select coalesce(sum(amount_minor),0)-(select coalesce(sum(credit_minor),0) from public.orders
          where user_id=o.user_id and currency=o.currency and payment_status='pending') into available
          from public.credit_ledger where user_id=o.user_id and currency=o.currency;
        if available<o.credit_minor then raise exception 'The store credit reserved on this order is no longer available. You can cancel it and review a new checkout.';end if;
      end if;
      if o.gift_invitation_id is not null then
        update public.gift_invitations g set status='buying' where g.id=o.gift_invitation_id and g.user_id=o.user_id and g.status='submitted'
          and exists(select from public.order_items i join public.design_revisions r on r.id=i.revision_id
            join public.design_revisions gr on gr.id=g.revision_id where i.order_id=o.id and i.variant_id=g.variant_id
            and notai_private.personalization(r)=notai_private.personalization(gr));
        if not found then raise exception 'This gift invitation has changed. Review it from Gifts.';end if;
      end if;
      update public.referral_attributions a set status='pending' where a.order_id=o.id and a.status='rejected'
        and exists(select from public.shirts s where s.id=a.source_shirt_id and coalesce(s.wearer_id,s.user_id)=a.referrer_id
          and notai_private.referral_shirt(s.qr_token,p_auth_user)=s.id);
    end if;
    update public.orders set checkout_generation=checkout_generation+1,checkout_reopened_at=now(),stripe_session_id=null,
      checkout_session_requested=false,checkout_attempt_id=null,checkout_lease_until=null,payment_status='pending',updated_at=now()
      where id=o.id returning * into o;
    insert into public.order_events(order_id,event_type,details) values(o.id,'unpaid_checkout_renewed',jsonb_build_object('generation',o.checkout_generation,'retired_session_hash',md5(p_session)));
  end if;
  return to_jsonb(o);
end $$;
revoke all on function notai_private.change_unpaid_checkout(uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function notai_private.change_unpaid_checkout(uuid,uuid,text,integer,text) to service_role;
create function public.change_unpaid_checkout(p_order uuid,p_auth_user uuid,p_session text,p_generation integer,p_action text)
returns jsonb language sql set search_path='' as $$
  select notai_private.change_unpaid_checkout(p_order,p_auth_user,p_session,p_generation,p_action)
$$;
revoke all on function public.change_unpaid_checkout(uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.change_unpaid_checkout(uuid,uuid,text,integer,text) to service_role;
CREATE OR REPLACE FUNCTION notai_private.claim_checkout(p_order uuid, p_auth_user uuid, p_attempt uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders;
begin
  select o1.* into o from public.orders o1 join public.profiles p on p.id=o1.user_id
  where o1.id=p_order and p.auth_user_id=p_auth_user and p.archived_at is null
  for update of o1;
  if o.id is null or o.payment_status<>'pending' or o.fulfillment_status<>'unfulfilled' or p_attempt is null then return null; end if;
  if o.checkout_lease_until>now() then return null; end if;
  -- Stripe's idempotency retention is finite. An old uncertain request requires reconciliation.
  if o.stripe_session_id is null and o.checkout_session_requested and coalesce(o.checkout_reopened_at,o.created_at)<now()-interval '23 hours' then
    return null;
  end if;
  update public.orders set checkout_attempt_id=p_attempt,checkout_lease_until=now()+interval '3 minutes'
  where id=o.id;
  return jsonb_build_object('generation',o.checkout_generation,'session_requested',o.checkout_session_requested,'session_id',o.stripe_session_id);
end $function$
;
CREATE OR REPLACE FUNCTION notai_private.process_payment(p_event text, p_order uuid, p_kind text, p_reference text, p_intent text, p_amount bigint, p_tax bigint, p_currency text, p_shipping jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders;a public.referral_attributions;earned public.credit_ledger;begin
 if p_kind not in ('paid','refund','expired') or p_event is null or length(p_event)>200 then raise exception 'Unsupported payment event';end if;
 select * into o from public.orders where id=p_order for update;if o.id is null then raise exception 'Order not found';end if;
 if exists(select 1 from public.payment_events where provider='stripe' and provider_event_id=p_event) then return;end if;
 if p_currency is distinct from o.currency or p_amount is null or p_amount<0 then raise exception 'Payment mismatch';end if;
 if p_kind='paid' then
  if p_reference is distinct from o.stripe_session_id or p_intent is null or p_tax is null or p_tax<0 or p_amount<>o.subtotal_minor+o.shipping_minor+p_tax-o.credit_minor or jsonb_typeof(p_shipping) is distinct from 'object' or p_shipping='{}' then raise exception 'Paid amount, shipping or session mismatch';end if;
  if o.fulfillment_status='cancelled' and o.payment_status='failed' then raise exception 'Payment on cancelled unpaid order requires reconciliation';end if;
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
  if p_reference is distinct from o.stripe_session_id then
   if exists(select from public.order_events e where e.order_id=o.id and e.event_type='unpaid_checkout_renewed' and e.details->>'retired_session_hash'=md5(p_reference)) then return;end if;
   raise exception 'Session mismatch';
  end if;
  update public.orders set payment_status='failed',updated_at=now() where id=o.id and payment_status='pending';
  if o.gift_invitation_id is not null and o.payment_status='pending' then update public.gift_invitations set status='submitted' where id=o.gift_invitation_id;end if;
  update public.referral_attributions set status='rejected' where order_id=o.id and status='pending';
 end if;
 insert into public.payment_events(order_id,provider,provider_event_id,payment_reference,event_type,amount_minor,currency,processing_status,processed_at) values(o.id,'stripe',p_event,p_reference,p_kind,p_amount,p_currency,'processed',now());
end $function$
;
commit;
