begin;

-- A failed order can still have submitted_at from its first acceptance. Keep its
-- retry separate from the original draft lease that tracking jobs can resume.
alter table public.printful_submissions
  add column retry_quote_id uuid,
  add column retry_provider_version bigint,
  add column retry_requested_at timestamptz;

create function notai_private.printful_retry_eligible(p_order uuid,p_provider bigint,p_updated bigint)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform notai_private.printful_eligible(p_order);
  perform 1 from public.printful_submissions where order_id=p_order and provider_id=p_provider
    and provider_status='failed' and provider_updated_at=p_updated and state='needs_attention'
    and approved_at is not null for update;
  if not found or exists(select 1 from public.shipments where order_id=p_order) then
    raise exception 'Only a linked, unshipped failed order can be retried';
  end if;
end $$;

create function public.quote_printful_retry(p_order uuid,p_provider bigint,p_updated bigint,p_hash text,p_minor bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare ticket uuid;
begin
  perform notai_private.printful_retry_eligible(p_order,p_provider,p_updated);
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or p_minor is null or p_minor<=0 then
    raise exception 'Invalid retry quote';
  end if;
  update public.printful_submissions set retry_quote_id=gen_random_uuid(),retry_provider_version=p_updated,
    quoted_at=now(),quoted_minor=p_minor,quote_hash=p_hash,retry_requested_at=null
  where order_id=p_order and (retry_requested_at is null or retry_requested_at<now()-interval '2 minutes')
  returning retry_quote_id into ticket;
  if ticket is null then raise exception 'Retry outcome is being checked'; end if;
  return ticket;
end $$;

create function public.claim_printful_retry(p_order uuid,p_provider bigint,p_updated bigint,p_hash text,p_minor bigint,p_quote uuid,p_owner uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare maximum bigint;
begin
  perform notai_private.printful_retry_eligible(p_order,p_provider,p_updated);
  if not exists(select 1 from public.shop_owners where auth_user_id=p_owner) then raise exception 'Owner access required'; end if;
  update public.printful_submissions set retry_requested_at=now(),approved_at=now(),approved_by=p_owner,approved_minor=quoted_minor
  where order_id=p_order and retry_quote_id=p_quote and retry_requested_at is null and retry_provider_version=p_updated
    and quote_hash=p_hash and quoted_at>now()-interval '15 minutes' and p_minor>0 and p_minor<=quoted_minor
  returning approved_minor into maximum;
  if maximum is null then raise exception 'Retry quote expired, changed or already used'; end if;
  insert into public.order_events(order_id,event_type,details) values(p_order,'printful_retry_approved',
    jsonb_build_object('owner',p_owner,'provider_id',p_provider,'quote_id',p_quote,'max_cost_minor',maximum));
end $$;

create function public.finish_printful_retry(p_order uuid,p_provider bigint,p_quote uuid,p_status text,p_updated bigint)
returns text language plpgsql security invoker set search_path='' as $$
declare s public.printful_submissions;
begin
  perform 1 from public.orders where id=p_order for update;
  select * into strict s from public.printful_submissions where order_id=p_order for update;
  if s.provider_id is distinct from p_provider or s.retry_quote_id is distinct from p_quote
     or p_quote is null then raise exception 'Retry approval changed'; end if;
  -- A tracking callback and the owner's request can observe the same confirmation.
  if s.retry_requested_at is null and s.retry_provider_version is null then return s.provider_status; end if;
  if s.retry_requested_at is null then raise exception 'Retry was not approved'; end if;
  if p_status is not null then
    -- A direct confirmation supersedes the exact failure it retried, even if
    -- the supplier timestamps both within one second. Later updates still win.
    if p_status in ('pending','inreview','inprocess') and s.provider_status='failed'
       and p_updated=s.retry_provider_version and p_updated=s.provider_updated_at then
      update public.printful_submissions set provider_status=p_status where order_id=p_order;
    end if;
    perform public.sync_printful_order(p_order,p_provider,p_status,p_updated,'[]'::jsonb);
    insert into public.order_events(order_id,event_type,details) values(p_order,'printful_retry_result',
      jsonb_build_object('provider_id',p_provider,'quote_id',p_quote,'provider_status',p_status));
  end if;
  update public.printful_submissions set retry_requested_at=null,retry_provider_version=null
  where order_id=p_order returning provider_status into s.provider_status;
  return s.provider_status;
end $$;

revoke all on function notai_private.printful_retry_eligible(uuid,bigint,bigint),
  public.quote_printful_retry(uuid,bigint,bigint,text,bigint),public.claim_printful_retry(uuid,bigint,bigint,text,bigint,uuid,uuid),
  public.finish_printful_retry(uuid,bigint,uuid,text,bigint) from public,anon,authenticated;
grant execute on function notai_private.printful_retry_eligible(uuid,bigint,bigint),
  public.quote_printful_retry(uuid,bigint,bigint,text,bigint),public.claim_printful_retry(uuid,bigint,bigint,text,bigint,uuid,uuid),
  public.finish_printful_retry(uuid,bigint,uuid,text,bigint) to service_role;
commit;
