-- Keep the initial request in order_events. Record a revised approval only after
-- the supplier has stopped and the order reflects the confirmed Stripe refunds.
create function public.reconfirm_cancellation_balance(p_order uuid,p_owner uuid,p_lease uuid,p_amount bigint)
returns void language plpgsql set search_path='' as $$
declare o public.orders; c public.order_cancellations;
begin
  select * into strict o from public.orders where id=p_order for update;
  select * into strict c from public.order_cancellations where order_id=p_order for update;
  if not exists(select from public.shop_owners where auth_user_id=p_owner)
    or c.state<>'refund_pending' or c.supplier_cancelled_at is null or c.refund_id is not null
    or c.lease_id is null or c.lease_id is distinct from p_lease or c.lease_until is null or c.lease_until<=now()
    or o.fulfillment_status<>'cancelled' or o.payment_status not in ('paid','partially_refunded')
    or p_amount is null or p_amount<=0 or p_amount is distinct from o.total_minor-o.refunded_minor then
    raise exception 'The cancellation changed. Review the refund again.';
  end if;
  update public.order_cancellations set amount_minor=p_amount where order_id=p_order;
  insert into public.order_events(order_id,event_type,details) values(p_order,'cancellation_reconfirmed',
    jsonb_build_object('owner',p_owner,'previous_minor',c.amount_minor,'refund_minor',p_amount));
end $$;
revoke all on function public.reconfirm_cancellation_balance(uuid,uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.reconfirm_cancellation_balance(uuid,uuid,uuid,bigint) to service_role;
