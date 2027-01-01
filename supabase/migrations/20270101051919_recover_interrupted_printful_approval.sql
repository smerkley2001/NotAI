-- The provider lookup happened outside this transaction. Never release a
-- replacement lease, an active approval or a submission already checkpointed.
create function public.recover_printful_approval(p_order uuid,p_lease uuid,p_provider bigint)
returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order for update;
  update public.printful_submissions
    set provider_id=p_provider, state='awaiting_approval', review_reason='check_draft',
        lease_id=null, lease_until=null, quote_id=null, checked_at=now()
    where order_id=p_order and state='submitting' and lease_id=p_lease and lease_until<=now()
      and approved_at is not null and submitted_at is null and provider_id is null
      and (p_provider is null or p_provider>0);
  if not found then raise exception 'The Printful approval changed. Refresh the order.';end if;
  insert into public.order_events(order_id,event_type,details) values(p_order,'printful_approval_recovered',
    jsonb_build_object('provider_id',p_provider));
end $$;
revoke all on function public.recover_printful_approval(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.recover_printful_approval(uuid,uuid,bigint) to service_role;
