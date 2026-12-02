begin;

create table public.printful_order_errors (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.printful_submissions(order_id),
  occurred_at timestamptz not null default now(),
  stage text not null check(stage in ('review','approval','refresh','estimate','catalog','lookup','create_draft','confirm','status','notification')),
  http_status integer check(http_status between 100 and 599),
  code text check(length(code) between 1 and 100),
  request_id text check(length(request_id) between 1 and 120),
  detail text not null check(length(detail) between 1 and 500),
  event_key text check(length(event_key) between 1 and 180),
  unique(order_id,event_key)
);
create index printful_order_errors_recent on public.printful_order_errors(order_id,occurred_at desc,id desc);
alter table public.printful_order_errors enable row level security;
revoke all on public.printful_order_errors from public,anon,authenticated,service_role;
grant select,insert on public.printful_order_errors to service_role;

create function public.record_printful_error(p_order uuid,p_stage text,p_http integer,p_code text,p_request text,
  p_detail text,p_event_key text,p_at timestamptz) returns void
language sql security invoker set search_path='' as $$
  insert into public.printful_order_errors(order_id,stage,http_status,code,request_id,detail,event_key,occurred_at)
  values(p_order,p_stage,p_http,p_code,p_request,p_detail,p_event_key,coalesce(p_at,now()))
  on conflict(order_id,event_key) do nothing
$$;
revoke all on function public.record_printful_error(uuid,text,integer,text,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_printful_error(uuid,text,integer,text,text,text,text,timestamptz) to service_role;

create or replace function public.sync_printful_order(p_order uuid,p_provider bigint,p_status text,p_updated bigint,p_shipments jsonb)
returns void language plpgsql set search_path='' as $$
declare o public.orders; s public.printful_submissions; package jsonb; shirt_id uuid; shipment uuid;
  total_units int; sent_units int; accepted boolean; reopened boolean; next_status text;
begin
  select * into strict o from public.orders where id=p_order for update;
  select * into strict s from public.printful_submissions where order_id=p_order for update;
  if s.provider_id is distinct from p_provider or s.approved_at is null or p_updated is null or p_status not in
    ('draft','inreview','pending','failed','canceled','inprocess','onhold','partial','fulfilled','archived') or p_status is null
    or jsonb_typeof(p_shipments) is distinct from 'array' then raise exception 'Invalid provider update';end if;
  -- A delayed pending notification from the same provider second must not revive a failed order.
  if s.provider_updated_at>p_updated or (s.provider_updated_at=p_updated and s.provider_status='failed' and p_status in ('inreview','pending','inprocess')) then return;end if;
  reopened=p_status='draft' and s.provider_status='failed' and s.state='needs_attention'
    and o.fulfillment_status='unfulfilled' and o.payment_status='paid' and o.refunded_minor=0 and jsonb_array_length(p_shipments)=0
    and not exists(select 1 from public.shipments where order_id=p_order);
  accepted=p_status in ('inreview','pending','inprocess','partial','fulfilled');
  update public.printful_submissions set provider_status=p_status,provider_updated_at=p_updated,checked_at=now(),
    submitted_at=case when reopened then null when accepted then coalesce(submitted_at,now()) else submitted_at end,
    quote_id=case when reopened or p_status='failed' then null else quote_id end,
    review_reason=case when reopened then 'check_draft' else review_reason end,
    state=case when reopened then 'awaiting_approval' when p_status in ('failed','canceled','archived','onhold') and not (p_status='onhold' and state in ('submitting','waiting_for_printful') and submitted_at is null) then 'needs_attention'
      when accepted then 'submitted'
      when p_status='draft' and (submitted_at is not null or state='needs_attention') then
        case when submitted_at is null then 'awaiting_approval' else 'needs_attention' end else state end,
    lease_id=case when accepted or reopened or p_status='failed' then null else lease_id end,
    lease_until=case when accepted or reopened or p_status='failed' then null else lease_until end
  where order_id=p_order;
  if p_status='failed' and s.provider_status is distinct from p_status then
    insert into public.printful_order_errors(order_id,stage,code,detail,event_key)
    values(p_order,'status','failed','Printful reported a failed order.','status:failed:'||p_updated)
    on conflict(order_id,event_key) do nothing;
  end if;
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
    when p_status='failed' and o.fulfillment_status='in_production'
      and not exists(select 1 from public.shipments where order_id=p_order) then 'unfulfilled'
    when accepted and o.fulfillment_status='unfulfilled' then 'in_production' else o.fulfillment_status end;
  if o.fulfillment_status not in ('delivered','cancelled','shipped') and next_status<>o.fulfillment_status then
    update public.orders set fulfillment_status=next_status,updated_at=now() where id=p_order;
  end if;
end $$;

-- Older submissions kept the most recent provider status but discarded the original failure detail.
insert into public.printful_order_errors(order_id,stage,code,detail,event_key,occurred_at)
select order_id,'status','failed','Printful reported a failed order. The original error detail was not saved.',
       'status:failed:'||coalesce(provider_updated_at,0), coalesce(checked_at,submitted_at,approved_at,now())
from public.printful_submissions where provider_status='failed'
on conflict(order_id,event_key) do nothing;

update public.orders o set fulfillment_status='unfulfilled',updated_at=now()
from public.printful_submissions s
where s.order_id=o.id and s.provider_status='failed' and s.state='needs_attention'
  and o.fulfillment_status='in_production' and not exists(select 1 from public.shipments where order_id=o.id);

commit;
