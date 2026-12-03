-- Provider dispute records are private to the service and owner reporting routines.
create table public.order_disputes (
  dispute_id text primary key, order_id uuid not null references public.orders(id),
  status text not null, amount_minor bigint not null check(amount_minor>=0),
  currency text not null, balance_net_minor bigint, evidence_due timestamptz,
  notice_version uuid not null default gen_random_uuid(), notice_sent_at timestamptz,
  event_time bigint not null, updated_at timestamptz not null default now()
);
create index order_disputes_order_idx on public.order_disputes(order_id);
alter table public.order_disputes enable row level security;
revoke all on public.order_disputes from public, anon, authenticated;
grant select,insert,update on public.order_disputes to service_role;

create function notai_private.dispute_hold(p_order uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select from public.order_disputes where order_id=p_order and status not in ('won','warning_closed','prevented'));
$$;

alter table public.referral_attributions drop constraint referral_attributions_status_check,
  add constraint referral_attributions_status_check check(status in
  ('pending','awaiting_shipment','disputed','qualified','rejected','reversed'));

create function notai_private.settle_referral(p_order uuid) returns void
language plpgsql security definer set search_path='' as $$
declare o public.orders; a public.referral_attributions; posted bigint; entries integer; target bigint:=0; next_status text;
begin
  select * into o from public.orders where id=p_order for update;
  select * into a from public.referral_attributions where order_id=p_order for update;
  if a.id is null or a.status in ('pending','rejected') then return; end if;
  select coalesce(sum(amount_minor),0),count(*) into posted,entries from public.credit_ledger where attribution_id=a.id;
  if o.refunded_minor>0 or exists(select from public.order_disputes where order_id=p_order and status='lost') then
    next_status:='reversed';
  elsif notai_private.dispute_hold(p_order) then next_status:='disputed';
  elsif o.payment_status='paid' and (o.fulfillment_status in ('shipped','delivered') or a.qualified_at is not null) then
    next_status:='qualified'; target:=a.reward_minor;
  else next_status:='awaiting_shipment';
  end if;
  if target<>posted then
    perform pg_advisory_xact_lock(hashtextextended(a.referrer_id::text,0));
    insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,attribution_id,idempotency_key)
      values(a.referrer_id,a.currency,target-posted,case when target<posted then 'reversal' when entries=0 then 'earn' else 'adjustment' end,
             o.id,a.id,'referral-settle:'||a.id||':'||entries);
  end if;
  update public.referral_attributions set status=next_status,
    qualified_at=case when next_status='qualified' then coalesce(qualified_at,now()) else qualified_at end where id=a.id;
  update public.network_edges set hidden_at=case when next_status in ('reversed','disputed') then coalesce(hidden_at,now()) else null end
    where attribution_id=a.id;
end $$;

create function notai_private.settle_shipped_referral() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.fulfillment_status in ('shipped','delivered') then perform notai_private.settle_referral(new.id);end if;
  return new;
end $$;
create trigger settle_shipped_referral after update of fulfillment_status on public.orders
  for each row when (old.fulfillment_status is distinct from new.fulfillment_status)
  execute function notai_private.settle_shipped_referral();

create function public.record_order_dispute(p_order uuid,p_intent text,p_id text,p_status text,p_amount bigint,
  p_currency text,p_net bigint,p_due timestamptz,p_event_time bigint) returns void language plpgsql set search_path='' as $$
declare o public.orders;
begin
  select * into strict o from public.orders where id=p_order for update;
  if o.stripe_payment_intent is distinct from p_intent or p_currency !~ '^[A-Z]{3}$' or
    p_status not in ('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','won','lost','prevented') then
    raise exception 'Dispute requires reconciliation';end if;
  insert into public.order_disputes(dispute_id,order_id,status,amount_minor,currency,balance_net_minor,evidence_due,event_time)
    values(p_id,p_order,p_status,p_amount,p_currency,p_net,p_due,p_event_time)
    on conflict(dispute_id) do update set status=excluded.status,amount_minor=excluded.amount_minor,
      balance_net_minor=excluded.balance_net_minor,evidence_due=excluded.evidence_due,event_time=excluded.event_time,updated_at=now(),
      notice_version=case when (order_disputes.status,order_disputes.evidence_due) is distinct from (excluded.status,excluded.evidence_due) then gen_random_uuid() else order_disputes.notice_version end,
      notice_sent_at=case when (order_disputes.status,order_disputes.evidence_due) is distinct from (excluded.status,excluded.evidence_due) then null else order_disputes.notice_sent_at end
    where order_disputes.order_id=p_order and order_disputes.event_time<=excluded.event_time
      and (order_disputes.status not in ('won','lost') or excluded.status in ('won','lost'));
  perform notai_private.settle_referral(p_order);
end $$;
revoke all on function public.record_order_dispute(uuid,text,text,text,bigint,text,bigint,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.record_order_dispute(uuid,text,text,text,bigint,text,bigint,timestamptz,bigint) to service_role;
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
    update public.referral_attributions set status='awaiting_shipment' where id=a.id;
    insert into public.network_edges(attribution_id) values(a.id) on conflict(attribution_id) do nothing;
    perform notai_private.settle_referral(o.id);
   end if;
  end if;
 elsif p_kind='refund' then
  if p_intent is distinct from o.stripe_payment_intent or o.payment_status not in ('paid','partially_refunded','refunded') or p_amount>o.total_minor then raise exception 'Refund mismatch';end if;
  if p_amount>o.refunded_minor then
   update public.orders set refunded_minor=p_amount,payment_status=case when p_amount=o.total_minor then 'refunded' else 'partially_refunded' end,updated_at=now() where id=o.id;
   if p_amount=o.total_minor and o.credit_minor>0 then insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,idempotency_key) values(o.user_id,o.currency,o.credit_minor,'refund',o.id,'credit-return:'||o.id::text) on conflict(idempotency_key) do nothing;end if;
   if p_amount=o.total_minor then update public.shirts set qr_state='disabled' where order_item_id in(select id from public.order_items where order_id=o.id);end if;
   perform notai_private.settle_referral(o.id);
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
CREATE OR REPLACE FUNCTION notai_private.printful_eligible(p_order uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform 1 from public.orders where id=p_order and payment_status='paid' and refunded_minor=0
    and fulfillment_status='unfulfilled' for update;
  if not found or notai_private.dispute_hold(p_order) or exists(select from public.order_cancellations where order_id=p_order)
    or not exists(select from public.order_print_jobs where order_id=p_order and state='ready') then
    raise exception 'Only fully paid, unfulfilled orders without a cancellation may be approved';
  end if;
end $function$
;
CREATE OR REPLACE FUNCTION notai_private.record_shipment(p_order uuid, p_carrier text, p_tracking text, p_key uuid, p_delivered boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders;shipment uuid;begin
 select * into o from public.orders where id=p_order and payment_status='paid' for update;if o.id is null then raise exception 'Only fully paid orders can be fulfilled';end if;
 if notai_private.dispute_hold(p_order) then raise exception 'Order has a payment dispute';end if;
 if p_carrier is null or length(btrim(p_carrier)) not between 1 and 100 or p_tracking is null or length(btrim(p_tracking)) not between 1 and 150 or p_key is null or p_delivered is null then raise exception 'Carrier and tracking required';end if;
 select id into shipment from public.shipments where provider_shipment_id='manual:'||p_key::text and order_id=p_order;
 if shipment is null then
  if exists(select 1 from public.shipment_shirts ss join public.order_items i on i.id=(select order_item_id from public.shirts where id=ss.shirt_id) where i.order_id=p_order) then raise exception 'Order already has a shipment';end if;
  insert into public.shipments(order_id,user_id,carrier,tracking_number,provider_shipment_id,shipped_at,delivered_at) values(o.id,o.user_id,btrim(p_carrier),btrim(p_tracking),'manual:'||p_key::text,now(),case when p_delivered then now() else null end) returning id into shipment;
  insert into public.shipment_shirts(shipment_id,shirt_id,user_id) select shipment,s.id,s.user_id from public.shirts s join public.order_items i on i.id=s.order_item_id where i.order_id=o.id;
 else
  if p_delivered then update public.shipments set delivered_at=coalesce(delivered_at,now()) where id=shipment;end if;
 end if;
 update public.orders set fulfillment_status=case when p_delivered then 'delivered' else 'shipped' end,updated_at=now() where id=o.id;
 insert into public.order_events(order_id,event_type,details) values(o.id,'shipment_recorded',jsonb_build_object('shipment_id',shipment));return shipment;
end $function$
;
CREATE OR REPLACE FUNCTION public.claim_printful_retry(p_order uuid, p_provider bigint, p_updated bigint, p_hash text, p_minor bigint, p_quote uuid, p_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare maximum bigint;
begin
  if notai_private.dispute_hold(p_order) then raise exception 'Order has a payment dispute';end if;
  perform notai_private.printful_retry_eligible(p_order,p_provider,p_updated);
  if not exists(select 1 from public.shop_owners where auth_user_id=p_owner) then raise exception 'Owner access required'; end if;
  update public.printful_submissions set retry_requested_at=now(),approved_at=now(),approved_by=p_owner,approved_minor=quoted_minor
  where order_id=p_order and retry_quote_id=p_quote and retry_requested_at is null and retry_provider_version=p_updated
    and quote_hash=p_hash and quoted_at>now()-interval '15 minutes' and p_minor>0 and p_minor<=quoted_minor
  returning approved_minor into maximum;
  if maximum is null then raise exception 'Retry quote expired, changed or already used'; end if;
  insert into public.order_events(order_id,event_type,details) values(p_order,'printful_retry_approved',
    jsonb_build_object('owner',p_owner,'provider_id',p_provider,'quote_id',p_quote,'max_cost_minor',maximum));
end $function$
;

-- The customer receives a fresh quote after a day if merchandise or shipping has changed.
create function notai_private.checkout_price_changed(p_order uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from public.orders o join public.order_items i on i.order_id=o.id
    join public.product_variants v on v.id=i.variant_id cross join public.shop_settings s
    where o.id=p_order and s.id and o.created_at<=now()-interval '24 hours'
      and (o.shipping_minor<>s.shipping_minor or i.unit_price_minor<>v.price_minor));
$$;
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
  if notai_private.checkout_price_changed(p_order) then raise exception 'Order price needs review' using errcode='P0002';end if;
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

create function public.review_fulfillment_margin(p_order uuid,p_quote uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare o public.orders; cost bigint; fee bigint; reward bigint; actual boolean;
begin
  select * into strict o from public.orders where id=p_order;
  select quoted_minor into strict cost from public.printful_submissions where order_id=p_order and
    (quote_id=p_quote or retry_quote_id=p_quote);
  select coalesce(sum(f.amount_minor),0) into fee from notai_private.finance_entries f
    where f.order_id=p_order and f.category='payment_fee' and f.basis='actual';
  select coalesce((select r.fees_complete from notai_private.order_finance_reviews r where r.order_id=p_order),false) into actual;
  if not actual then fee:=greatest(fee,round(o.total_minor*0.029)::bigint+30);end if;
  select coalesce((select a.reward_minor from public.referral_attributions a where a.order_id=p_order and a.status not in ('rejected','reversed')),0) into reward;
  return jsonb_build_object('pretax',o.total_minor-o.tax_minor,'fees',fee,'actual_fee',actual,'reward',reward,
    'net',o.total_minor-o.tax_minor-cost-fee-reward);
end $$;
create function public.claim_reviewed_printful(p_order uuid,p_owner uuid,p_quote uuid,p_hash text,p_loss bigint,
  p_provider bigint default null,p_updated bigint default null,p_minor bigint default null) returns jsonb language plpgsql set search_path='' as $$
declare margin jsonb; claim jsonb; net bigint;
begin
  perform 1 from public.orders where id=p_order for update;
  perform 1 from public.printful_submissions where order_id=p_order for update;
  margin:=public.review_fulfillment_margin(p_order,p_quote);
  net:=(margin->>'net')::bigint;
  if net<0 and p_loss is distinct from -net then raise exception 'Review and confirm the projected loss before approval';end if;
  if p_provider is null then claim:=public.claim_printful_approval(p_order,p_owner,p_quote,p_hash);
  else perform public.claim_printful_retry(p_order,p_provider,p_updated,p_hash,p_minor,p_quote,p_owner);claim:='true';end if;
  if net<0 then insert into public.order_events(order_id,event_type,details)
    values(p_order,'fulfillment_loss_accepted',margin||jsonb_build_object('owner',p_owner,'quote',p_quote));end if;
  return claim;
end $$;

revoke all on function public.review_fulfillment_margin(uuid,uuid),public.claim_reviewed_printful(uuid,uuid,uuid,text,bigint,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.review_fulfillment_margin(uuid,uuid),public.claim_reviewed_printful(uuid,uuid,uuid,text,bigint,bigint,bigint,bigint) to service_role;
revoke all on function notai_private.settle_referral(uuid),notai_private.dispute_hold(uuid),notai_private.settle_shipped_referral(),notai_private.checkout_price_changed(uuid) from public,anon,authenticated;
grant execute on function notai_private.settle_referral(uuid),notai_private.dispute_hold(uuid),notai_private.checkout_price_changed(uuid) to service_role;
CREATE OR REPLACE FUNCTION notai_private.finance_report_sized(p_from date, p_to date, p_offset integer, p_order uuid, p_page_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare actor uuid:=auth.uid();result jsonb;begin
 if actor is null or not exists(select 1 from public.shop_owners where auth_user_id=actor) then raise exception 'Owner access required.' using errcode='42501';end if;
 if p_page_size is null or p_page_size not in (20,25) then raise exception 'Invalid page size.';end if;
 if p_from is null or p_to is null or p_to<p_from or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Check dates and page.';end if;
 if p_order is not null and not exists(select 1 from public.orders where id=p_order and currency='USD' and payment_status in('paid','partially_refunded','refunded')) then raise exception 'Paid USD order not found.';end if;
 with selected as(select * from notai_private.finance_order_metrics where (p_order is not null and id=p_order) or (p_order is null and created_at >= (p_from::timestamp at time zone 'America/Chicago') and created_at < ((p_to+1)::timestamp at time zone 'America/Chicago'))),summary as(
 select count(*) as order_count,coalesce(sum(original_revenue),0) as sales_before_refunds,coalesce(sum(revenue_refunded),0) as refunds_excluding_tax,coalesce(sum(net_revenue),0) as net_revenue,coalesce(sum(tax_minor-tax_refunded),0) as net_customer_tax,
 coalesce(sum(cogs_actual),0) as recorded_cogs,coalesce(sum(fees_actual),0) as recorded_fees,count(*) filter(where not cogs_complete) as missing_cogs,count(*) filter(where not fees_complete) as missing_fees,count(*) filter(where refund_estimated) as estimated_refunds,
 case when bool_and(cogs_complete) or count(*)=0 then coalesce(sum(gross_profit),0) else null end as gross_profit,
 case when bool_and(cogs_complete and fees_complete) or count(*)=0 then coalesce(sum(contribution),0) else null end as contribution,
 coalesce(sum(gross_profit) filter(where cogs_complete),0) as reviewed_gross_profit,count(*) filter(where cogs_complete) as reviewed_orders from selected),
 page as(select s.*, d.dispute_count, d.dispute_net from selected s left join lateral
 (select count(*) as dispute_count, case when count(balance_net_minor)=count(*) then coalesce(sum(balance_net_minor),0) end as dispute_net from public.order_disputes where order_id=s.id) d on true
 order by created_at desc,id desc limit p_page_size offset p_offset),
 expenses as(select coalesce(sum(amount_minor),0) as operating_expenses from notai_private.finance_entries where category like 'opex_%' and basis='actual' and occurred_on between p_from and p_to)
 select jsonb_build_object('currency','USD','dispute_count',(select count(*) from public.order_disputes d join selected on selected.id=d.order_id),'dispute_net',(select case when count(d.balance_net_minor)=count(*) then coalesce(sum(d.balance_net_minor),0) end from public.order_disputes d join selected on selected.id=d.order_id),'summary',(select to_jsonb(s)||jsonb_build_object('gross_margin_percent',case when s.gross_profit is not null and s.net_revenue>0 then round(100.0*s.gross_profit/s.net_revenue,2) else null end,'operating_expenses',e.operating_expenses,'after_expenses',case when s.contribution is not null then s.contribution-e.operating_expenses else null end) from summary s cross join expenses e),'orders',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb),
 'entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_on desc,e.created_at desc,e.id desc) from(select f.*,exists(select 1 from notai_private.finance_entries r where r.reverses_id=f.id) as reversed from notai_private.finance_entries f where (p_order is not null and f.order_id=p_order) or (p_order is null and f.occurred_on between p_from and p_to) order by f.occurred_on desc,f.created_at desc,f.id desc limit p_page_size offset p_offset)e),'[]'::jsonb),
 'cost_sources',case when p_order is not null then (
   select jsonb_build_object(
     'cogs_actual', count(*) filter(where f.basis='actual' and f.category like 'cogs_%') > 0,
     'cogs_estimate', count(*) filter(where f.basis='estimate' and f.category like 'cogs_%') > 0,
     'fees_actual', count(*) filter(where f.basis='actual' and f.category='payment_fee') > 0,
     'fees_estimate', count(*) filter(where f.basis='estimate' and f.category='payment_fee') > 0,
     'printful',(select jsonb_build_object('quote_minor',s.quoted_minor,'status',s.provider_status,'id',s.provider_id)
                  from public.printful_submissions s where s.order_id=p_order))
   from notai_private.finance_entries f where f.order_id=p_order and f.reverses_id is null
     and not exists(select 1 from notai_private.finance_entries reversal where reversal.reverses_id=f.id)
 ) end,
 'entry_count',(select count(*) from notai_private.finance_entries f where (p_order is not null and f.order_id=p_order) or (p_order is null and f.occurred_on between p_from and p_to)),
 'credit_liability',(select coalesce(sum(greatest(balance,0)),0) from(select sum(amount_minor) as balance from public.credit_ledger where currency='USD' group by user_id)b),
 'reviews',case when p_order is not null then coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from(select actor_id,details,created_at from notai_private.finance_review_events where order_id=p_order order by created_at desc limit 10)r),'[]'::jsonb) else '[]'::jsonb end) into result;
 return result;
end $function$
;

create function public.sync_cancellation_refund(p_order uuid,p_previous text,p_refund text,p_status text,p_complete boolean)
returns void language sql set search_path='' as $$
  update public.order_cancellations set checked_at=now(),refund_id=coalesce(p_refund,refund_id),
    refund_status=case when p_refund is null then refund_status else p_status end,
    state=case when p_complete then 'complete' else state end,
    completed_at=case when p_complete then coalesce(completed_at,now()) else completed_at end
  where order_id=p_order and state<>'complete' and refund_id is not distinct from p_previous
    and (p_complete or refund_id is distinct from p_refund or refund_status is null
      or refund_status not in ('succeeded','failed','canceled') or refund_status=p_status);
$$;
revoke all on function public.sync_cancellation_refund(uuid,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.sync_cancellation_refund(uuid,text,text,text,boolean) to service_role;

create function public.dispute_alert_recipients() returns text[] language sql stable security definer set search_path='' as $$
  select array_agg(distinct u.email order by u.email) from public.shop_owners o join auth.users u on u.id=o.auth_user_id
  where u.email is not null and btrim(u.email)<>'';
$$;
revoke all on function public.dispute_alert_recipients() from public,anon,authenticated;
grant execute on function public.dispute_alert_recipients() to service_role;

-- A paid introduction and spendable credit have separate lifecycles.
CREATE OR REPLACE FUNCTION notai_private.record_introduction(p_order uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where order_id=p_order and (qualified_at is not null or status in ('awaiting_shipment','disputed','qualified')) and referrer_id<>buyer;
  -- Establish the parent first. A root or an existing parent can never be reparented into a cycle.
  if source_wearer is not null then
    insert into notai_private.network_people(profile_id) values (source_wearer) on conflict do nothing;
  end if;
  insert into notai_private.network_people(profile_id,parent_id) values (buyer,source_wearer) on conflict do nothing;
end $function$
;

alter table public.orders add column replacement_checkout boolean not null default false;
grant select(replacement_checkout) on public.orders to authenticated;
CREATE OR REPLACE FUNCTION notai_private.change_unpaid_checkout(p_order uuid, p_auth_user uuid, p_session text, p_generation integer, p_action text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders; available bigint;
begin
  select o1.* into o from public.orders o1 join public.profiles p on p.id=o1.user_id
    where o1.id=p_order and p.auth_user_id=p_auth_user and p.archived_at is null for update of o1;
  if o.id is null or p_action is null or p_action not in ('cancel','replace','renew') then raise exception 'Order unavailable';end if;
  if p_action in ('cancel','replace') and o.fulfillment_status='cancelled' and o.payment_status='failed' then return to_jsonb(o);end if;
  if o.payment_status not in ('pending','failed') or o.fulfillment_status<>'unfulfilled' or o.stripe_payment_intent is not null
    or o.stripe_session_id is distinct from p_session or o.checkout_generation is distinct from p_generation
    or o.checkout_lease_until>now()
    or (o.payment_status='pending' and o.checkout_session_requested and p_session is null)
    or exists(select from public.shipments where order_id=o.id)
    then raise exception 'Order changed. Refresh its payment status and try again.';end if;
  if p_action in ('cancel','replace') then
    if o.gift_invitation_id is not null and o.payment_status='pending' then
      update public.gift_invitations set status='submitted' where id=o.gift_invitation_id and status='buying';
    end if;
    update public.referral_attributions set status='rejected' where order_id=o.id and status='pending';
    update public.shirts set qr_state='disabled' where qr_state='pending'
      and order_item_id in(select id from public.order_items where order_id=o.id);
    update public.orders set payment_status='failed',fulfillment_status='cancelled',replacement_checkout=(p_action='replace'),updated_at=now(),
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
end $function$
;

alter table public.orders add column replaces_order_id uuid references public.orders(id);
create unique index order_single_replacement on public.orders(replaces_order_id) where replaces_order_id is not null;

create function public.prepare_replacement_order(p_replaces uuid,p_auth_user uuid,p_revision uuid,p_variant uuid,p_quantity integer,
  p_shipping_minor bigint,p_referral text,p_key uuid,p_gift text,p_use_credit boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare original public.orders; existing public.orders; replacement jsonb; source_token text;
begin
  select o.* into strict original from public.orders o join public.profiles p on p.id=o.user_id
    where o.id=p_replaces and p.auth_user_id=p_auth_user and p.archived_at is null and o.replacement_checkout
    and o.fulfillment_status='cancelled' and o.payment_status='failed' for update of o;
  select * into existing from public.orders where replaces_order_id=p_replaces;
  if found then return to_jsonb(existing)||jsonb_build_object('existing_replacement',true);end if;
  if not exists(select from public.order_items where order_id=p_replaces and revision_id=p_revision) then raise exception 'Original design required';end if;
  select s.qr_token into source_token from public.referral_attributions a join public.shirts s on s.id=a.source_shirt_id
    where a.order_id=p_replaces and coalesce(s.wearer_id,s.user_id)=a.referrer_id;
  replacement:=notai_private.prepare_order(p_auth_user,p_revision,p_variant,p_quantity,p_shipping_minor,source_token,gen_random_uuid(),p_gift,p_use_credit);
  update public.orders set replaces_order_id=p_replaces where id=(replacement->>'id')::uuid;
  return replacement;
end $$;
revoke all on function public.prepare_replacement_order(uuid,uuid,uuid,uuid,integer,bigint,text,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.prepare_replacement_order(uuid,uuid,uuid,uuid,integer,bigint,text,uuid,text,boolean) to service_role;

CREATE OR REPLACE FUNCTION notai_private.guard_printful_handoff()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare target uuid;begin
  if tg_table_name='orders' then
    if old.fulfillment_status=new.fulfillment_status or new.fulfillment_status<>'in_production' then return new;end if;
    target=new.id;
    if exists(select 1 from public.printful_submissions where order_id=target and submitted_at is not null) then return new;end if;
    if notai_private.dispute_hold(target) then raise exception 'Production on hold for payment dispute';end if;
  else
    if new.provider_shipment_id not like 'manual:%' then return new;end if;
    target=new.order_id;
  end if;
  if exists(select 1 from public.order_items where order_id=target and product_snapshot->>'fulfillment_provider'='Printful') then
    raise exception 'Use the Printful approval in the Fulfillment desk';
  end if;
  return new;
end $function$
;
