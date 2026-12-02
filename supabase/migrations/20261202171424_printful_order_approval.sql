begin;

create table public.printful_submissions (
  order_id uuid primary key references public.orders(id),
  state text not null default 'awaiting_approval' check (state in ('awaiting_approval','submitting','waiting_for_printful','submitted','needs_attention')),
  quote_id uuid, quote_hash text, quoted_minor bigint, quoted_at timestamptz,
  approved_by uuid references auth.users(id), approved_at timestamptz, approved_minor bigint,
  lease_id uuid, lease_until timestamptz,
  provider_id bigint unique, provider_status text, provider_updated_at bigint,
  submitted_at timestamptz, checked_at timestamptz,
  review_reason text check (review_reason in ('price_changed','approval_changed','check_draft')),
  check (quoted_minor is null or quoted_minor>0),
  check (approved_minor is null or approved_minor>0)
);
alter table public.printful_submissions enable row level security;
revoke all on public.printful_submissions from public,anon,authenticated;
grant select,insert,update on public.printful_submissions to service_role;
create index printful_sync_due on public.printful_submissions(checked_at nulls first) where provider_id is not null;
create index printful_approved_by on public.printful_submissions(approved_by) where approved_by is not null;

create function notai_private.queue_printful_order() returns trigger language plpgsql set search_path='' as $$
begin
  if new.state='ready' and exists(select 1 from public.order_items where order_id=new.order_id and product_snapshot->>'fulfillment_provider'='Printful') then
    insert into public.printful_submissions(order_id) values(new.order_id) on conflict do nothing;
  end if;
  return new;
end $$;
create trigger queue_printful_after_files after insert or update of state on public.order_print_jobs
  for each row execute function notai_private.queue_printful_order();
insert into public.printful_submissions(order_id)
select j.order_id from public.order_print_jobs j join public.orders o on o.id=j.order_id
where j.state='ready' and o.payment_status='paid' and o.fulfillment_status='unfulfilled'
and exists(select 1 from public.order_items i where i.order_id=o.id and i.product_snapshot->>'fulfillment_provider'='Printful')
on conflict do nothing;

-- Lock the order before its submission in every transition, including carrier imports.
create function notai_private.printful_eligible(p_order uuid) returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.orders where id=p_order and payment_status='paid' and refunded_minor=0
    and fulfillment_status='unfulfilled' for update;
  if not found or not exists(select 1 from public.order_print_jobs where order_id=p_order and state='ready') then
    raise exception 'Only fully paid, unfulfilled orders with ready files may be approved';
  end if;
end $$;

create function public.quote_printful_order(p_order uuid,p_hash text,p_minor bigint) returns uuid language plpgsql set search_path='' as $$
declare q uuid; begin
  perform notai_private.printful_eligible(p_order);
  if p_hash is null or p_hash!~'^[a-f0-9]{64}$' or p_minor is null or p_minor<=0 then raise exception 'Invalid estimate';end if;
  update public.printful_submissions set quote_id=gen_random_uuid(),quote_hash=p_hash,quoted_minor=p_minor,
    quoted_at=now(),state='awaiting_approval',lease_id=null,lease_until=null
  where order_id=p_order and submitted_at is null and
    (state='awaiting_approval' or (state='submitting' and lease_until<=now())) returning quote_id into q;
  if q is null then raise exception 'Order is busy or has already been sent';end if;
  return q;
end $$;

create function public.claim_printful_approval(p_order uuid,p_owner uuid,p_quote uuid,p_hash text) returns jsonb language plpgsql set search_path='' as $$
declare s public.printful_submissions;begin
  perform notai_private.printful_eligible(p_order);
  if not exists(select 1 from public.shop_owners where auth_user_id=p_owner) then raise exception 'Owner access required';end if;
  update public.printful_submissions set state='submitting',review_reason=null,approved_by=p_owner,approved_at=now(),approved_minor=quoted_minor,
    lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
  where order_id=p_order and state='awaiting_approval' and submitted_at is null and quote_id=p_quote and quote_hash=p_hash
    and quoted_at>now()-interval '15 minutes' returning * into s;
  if s.lease_id is null then raise exception 'Review the current estimate before approving';end if;
  insert into public.order_events(order_id,event_type,details) values(p_order,'printful_approved',
    jsonb_build_object('owner',p_owner,'max_cost_minor',s.approved_minor,'quote_id',p_quote,'fingerprint',p_hash));
  return jsonb_build_object('lease',s.lease_id,'limit',s.approved_minor,'provider_id',s.provider_id);
end $$;

create function public.check_printful_approval(p_order uuid,p_lease uuid,p_provider bigint,p_cost bigint,p_hash text) returns boolean language plpgsql set search_path='' as $$
declare s public.printful_submissions;begin
  perform notai_private.printful_eligible(p_order);
  select * into s from public.printful_submissions where order_id=p_order for update;
  if s.order_id is null or s.state<>'submitting' or s.lease_id is distinct from p_lease or s.lease_until<=now()
    or s.quote_hash is distinct from p_hash or not exists(select 1 from public.shop_owners where auth_user_id=s.approved_by)
    or p_provider is null or p_provider<=0 or (s.provider_id is not null and s.provider_id<>p_provider) then raise exception 'Approval is no longer valid';end if;
  update public.printful_submissions set provider_id=p_provider where order_id=p_order;
  return coalesce(p_cost>0 and p_cost<=s.approved_minor,false);
end $$;

create function public.wait_for_printful_files(p_order uuid,p_lease uuid) returns void language plpgsql set search_path='' as $$
begin
  update public.printful_submissions set state='waiting_for_printful',lease_id=null,lease_until=null
    where order_id=p_order and state='submitting' and lease_id=p_lease and provider_id is not null and submitted_at is null;
  if not found then raise exception 'Approval changed';end if;
end $$;

-- Resumption can only finish the existing supplier draft for a specific, auditable owner approval.
create function public.resume_printful_approval(p_order uuid,p_hash text) returns jsonb language plpgsql set search_path='' as $$
declare s public.printful_submissions;begin
  perform notai_private.printful_eligible(p_order);
  select * into strict s from public.printful_submissions where order_id=p_order for update;
  if s.submitted_at is not null or s.provider_id is null or
    not(s.state='waiting_for_printful' or (s.state='submitting' and s.lease_until<=now())) then return null;end if;
  if s.approved_at is null or s.approved_at<now()-interval '48 hours' or s.quote_hash is distinct from p_hash or
    not exists(select 1 from public.shop_owners where auth_user_id=s.approved_by) then
    update public.printful_submissions set state='awaiting_approval',quote_id=null,lease_id=null,lease_until=null,review_reason='approval_changed' where order_id=p_order;
    return null;
  end if;
  update public.printful_submissions set state='submitting',lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where order_id=p_order returning * into s;
  return jsonb_build_object('lease',s.lease_id,'limit',s.approved_minor,'provider_id',s.provider_id);
end $$;

create function public.release_printful_approval(p_order uuid,p_lease uuid,p_reason text default 'check_draft') returns void language sql set search_path='' as $$
  update public.printful_submissions set state='awaiting_approval',lease_id=null,lease_until=null,quote_id=null,review_reason=p_reason
  where order_id=p_order and state='submitting' and lease_id=p_lease and submitted_at is null;
$$;

-- A manual shipment or status change must never bypass approval for a mapped order.
create function notai_private.guard_printful_handoff() returns trigger language plpgsql set search_path='' as $$
declare target uuid;begin
  if tg_table_name='orders' then
    if old.fulfillment_status=new.fulfillment_status or new.fulfillment_status<>'in_production' then return new;end if;
    target=new.id;
    if exists(select 1 from public.printful_submissions where order_id=target and submitted_at is not null) then return new;end if;
  else
    if new.provider_shipment_id not like 'manual:%' then return new;end if;
    target=new.order_id;
  end if;
  if exists(select 1 from public.order_items where order_id=target and product_snapshot->>'fulfillment_provider'='Printful') then
    raise exception 'Use the Printful approval in the Fulfillment desk';
  end if;
  return new;
end $$;
create trigger guard_printful_status before update of fulfillment_status on public.orders
  for each row execute function notai_private.guard_printful_handoff();
create trigger guard_printful_manual_shipment before insert on public.shipments
  for each row execute function notai_private.guard_printful_handoff();

create function public.sync_printful_order(p_order uuid,p_provider bigint,p_status text,p_updated bigint,p_shipments jsonb)
returns void language plpgsql set search_path='' as $$
declare o public.orders; s public.printful_submissions; package jsonb; shirt_id uuid; shipment uuid;
  total_units int; sent_units int; accepted boolean; next_status text;
begin
  select * into strict o from public.orders where id=p_order for update;
  select * into strict s from public.printful_submissions where order_id=p_order for update;
  if s.provider_id is distinct from p_provider or s.approved_at is null or p_updated is null or p_status not in
    ('draft','inreview','pending','failed','canceled','inprocess','onhold','partial','fulfilled','archived') or p_status is null
    or jsonb_typeof(p_shipments) is distinct from 'array' then raise exception 'Invalid provider update';end if;
  if s.provider_updated_at>p_updated then return;end if;
  accepted=p_status in ('inreview','pending','inprocess','partial','fulfilled');
  update public.printful_submissions set provider_status=p_status,provider_updated_at=p_updated,checked_at=now(),
    submitted_at=case when accepted then coalesce(submitted_at,now()) else submitted_at end,
    state=case when p_status in ('failed','canceled','archived','onhold') and not (p_status='onhold' and state in ('submitting','waiting_for_printful') and submitted_at is null) then 'needs_attention'
      when accepted then 'submitted'
      when p_status='draft' and (submitted_at is not null or state='needs_attention') then
        case when submitted_at is null then 'awaiting_approval' else 'needs_attention' end else state end,
    lease_id=case when accepted then null else lease_id end,lease_until=case when accepted then null else lease_until end
  where order_id=p_order;
  if accepted and s.submitted_at is null then
    insert into public.order_events(order_id,event_type,details) values(p_order,'printful_submitted',jsonb_build_object('provider_id',p_provider));
  end if;
  for package in select value from jsonb_array_elements(p_shipments) loop
    insert into public.shipments(order_id,user_id,carrier,tracking_number,tracking_url,provider_shipment_id,shipped_at)
      values(o.id,o.user_id,package->>'carrier',package->>'tracking',package->>'url','printful:'||p_provider||':'||(package->>'id'),(package->>'shipped_at')::timestamptz)
      on conflict(provider_shipment_id) do update set carrier=coalesce(excluded.carrier,public.shipments.carrier),
        tracking_number=coalesce(excluded.tracking_number,public.shipments.tracking_number),tracking_url=coalesce(excluded.tracking_url,public.shipments.tracking_url)
      where public.shipments.order_id=excluded.order_id returning id into strict shipment;
    for shirt_id in select value::uuid from jsonb_array_elements_text(package->'shirts') loop
      if not exists(select 1 from public.shirts sh join public.order_items i on i.id=sh.order_item_id where sh.id=shirt_id and i.order_id=o.id) then raise exception 'Invalid shipment item';end if;
      insert into public.shipment_shirts(shipment_id,shirt_id,user_id) values(shipment,shirt_id,o.user_id) on conflict do nothing;
    end loop;
  end loop;
  select count(*),count(ss.shirt_id) into total_units,sent_units from public.shirts sh join public.order_items i on i.id=sh.order_item_id
    left join public.shipment_shirts ss on ss.shirt_id=sh.id where i.order_id=o.id;
  next_status=case when total_units>0 and sent_units=total_units then 'shipped' when sent_units>0 then 'partially_shipped'
    when accepted and o.fulfillment_status='unfulfilled' then 'in_production' else o.fulfillment_status end;
  if o.fulfillment_status not in ('delivered','cancelled','shipped') and next_status<>o.fulfillment_status then
    update public.orders set fulfillment_status=next_status,updated_at=now() where id=p_order;
  end if;
end $$;

revoke all on function notai_private.queue_printful_order(),notai_private.guard_printful_handoff(),notai_private.printful_eligible(uuid) from public,anon,authenticated;
grant execute on function notai_private.printful_eligible(uuid) to service_role;
revoke all on function public.quote_printful_order(uuid,text,bigint),public.claim_printful_approval(uuid,uuid,uuid,text),
  public.check_printful_approval(uuid,uuid,bigint,bigint,text),public.release_printful_approval(uuid,uuid,text),public.wait_for_printful_files(uuid,uuid),public.resume_printful_approval(uuid,text),
  public.sync_printful_order(uuid,bigint,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.quote_printful_order(uuid,text,bigint),public.claim_printful_approval(uuid,uuid,uuid,text),
  public.check_printful_approval(uuid,uuid,bigint,bigint,text),public.release_printful_approval(uuid,uuid,text),public.wait_for_printful_files(uuid,uuid),public.resume_printful_approval(uuid,text),
  public.sync_printful_order(uuid,bigint,text,bigint,jsonb) to service_role;

commit;
