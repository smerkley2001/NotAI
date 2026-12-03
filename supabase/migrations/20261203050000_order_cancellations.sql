begin;
create table public.order_cancellations (
  order_id uuid primary key references public.orders(id),
  requested_by uuid not null references auth.users(id),
  reason text not null check(length(btrim(reason)) between 1 and 500),
  amount_minor bigint not null check(amount_minor>=0),
  state text not null default 'requested' check(state in ('requested','refund_pending','complete')),
  supplier_cancelled_at timestamptz,
  refund_id text unique, refund_status text,
  lease_id uuid, lease_until timestamptz,
  requested_at timestamptz not null default now(), completed_at timestamptz, checked_at timestamptz
);
alter table public.order_cancellations enable row level security;
revoke all on public.order_cancellations from public,anon,authenticated;
grant select,insert,update,delete on public.order_cancellations to service_role;

create function public.claim_order_cancellation(p_order uuid,p_owner uuid,p_reason text,p_amount bigint,p_lease uuid)
returns jsonb language plpgsql set search_path='' as $$
declare o public.orders; c public.order_cancellations; s public.printful_submissions;
begin
  select * into strict o from public.orders where id=p_order for update;
  if not exists(select from public.shop_owners where auth_user_id=p_owner) then raise exception 'Owner access required';end if;
  select * into c from public.order_cancellations where order_id=p_order for update;
  if c.state='complete' then return to_jsonb(c);end if;
  if c.lease_until>now() then raise exception 'Cancellation is being checked. Try again shortly.';end if;
  if c.order_id is null then
    if o.payment_status not in ('paid','partially_refunded','refunded') or o.stripe_payment_intent is null
      or o.fulfillment_status not in ('unfulfilled','in_production','cancelled')
      or exists(select from public.shipments where order_id=p_order) then
      raise exception 'Only paid, unshipped orders can be cancelled.';
    end if;
    if p_reason is null or length(btrim(p_reason)) not between 1 and 500 or p_amount is null or p_amount<0 or p_amount>o.total_minor then
      raise exception 'Review the refund and enter a cancellation reason.';
    end if;
    select * into s from public.printful_submissions where order_id=p_order for update;
    if s.state='submitting' or s.retry_requested_at is not null then
      raise exception 'Refresh the active Printful submission before cancelling.';
    end if;
    insert into public.order_cancellations(order_id,requested_by,reason,amount_minor)
      values(p_order,p_owner,btrim(p_reason),p_amount);
    insert into public.order_events(order_id,event_type,details) values(p_order,'cancellation_requested',
      jsonb_build_object('owner',p_owner,'reason',btrim(p_reason),'refund_minor',p_amount));
  end if;
  update public.order_cancellations set lease_id=p_lease,lease_until=now()+interval '3 minutes'
    where order_id=p_order returning * into c;
  return to_jsonb(c);
end $$;

create function public.decline_order_cancellation(p_order uuid,p_lease uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order for update;
  delete from public.order_cancellations where order_id=p_order and lease_id=p_lease
    and state='requested' and supplier_cancelled_at is null and refund_id is null;
  if found then
    insert into public.order_events(order_id,event_type,details)
      values(p_order,'cancellation_declined','{"reason":"Supplier production has advanced"}');
  end if;
end $$;

create function public.stop_cancelled_order(p_order uuid,p_lease uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order for update;
  if not exists(select from public.order_cancellations where order_id=p_order and lease_id=p_lease and lease_until>now())
    then raise exception 'Cancellation changed. Check its status.';end if;
  if exists(select from public.shipments where order_id=p_order) then raise exception 'This order has shipped.';end if;
  update public.order_cancellations set supplier_cancelled_at=coalesce(supplier_cancelled_at,now()),state='refund_pending'
    where order_id=p_order;
  update public.orders set fulfillment_status='cancelled',updated_at=now() where id=p_order;
end $$;

create or replace function notai_private.printful_eligible(p_order uuid) returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order and payment_status='paid' and refunded_minor=0
    and fulfillment_status='unfulfilled' for update;
  if not found or exists(select from public.order_cancellations where order_id=p_order)
    or not exists(select from public.order_print_jobs where order_id=p_order and state='ready') then
    raise exception 'Only fully paid, unfulfilled orders without a cancellation may be approved';
  end if;
end $$;

create function notai_private.guard_cancellation_shipment() returns trigger language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=new.order_id for update;
  if exists(select from public.order_cancellations where order_id=new.order_id) then
    raise exception 'This order has a cancellation request. Check it before shipping.';
  end if;
  return new;
end $$;
create trigger guard_cancellation_shipment before insert on public.shipments
  for each row execute function notai_private.guard_cancellation_shipment();
revoke all on function public.claim_order_cancellation(uuid,uuid,text,bigint,uuid),public.stop_cancelled_order(uuid,uuid),public.decline_order_cancellation(uuid,uuid),
  notai_private.guard_cancellation_shipment() from public,anon,authenticated;
grant execute on function public.claim_order_cancellation(uuid,uuid,text,bigint,uuid),public.stop_cancelled_order(uuid,uuid),public.decline_order_cancellation(uuid,uuid)
  to service_role;
commit;
