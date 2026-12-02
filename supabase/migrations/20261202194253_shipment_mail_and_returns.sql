alter table public.shipments add column returned_at timestamptz, add column return_reason text;
create index shipments_returned_at on public.shipments(returned_at desc) where returned_at is not null;
create table public.shipment_email_deliveries(
 shipment_id uuid primary key references public.shipments(id), order_id uuid not null references public.orders(id),
 state text not null default 'pending' check(state in ('pending','sending','sent','review','cancelled')),
 next_attempt timestamptz not null default now(), lease uuid, lease_until timestamptz, uncertain_since timestamptz,
 message jsonb, attempts integer not null default 0, sent_at timestamptz, provider_id text
);
alter table public.shipment_email_deliveries enable row level security;
revoke all on public.shipment_email_deliveries from public,anon,authenticated;
grant select,update on public.shipment_email_deliveries to service_role;
create index shipment_email_queue on public.shipment_email_deliveries(next_attempt) where state in ('pending','sending');
create function notai_private.queue_shipment_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.returned_at is not null then
  update public.shipment_email_deliveries set state='cancelled' where shipment_id=new.id and state='pending' and uncertain_since is null;
 elsif new.shipped_at is not null and (nullif(btrim(new.tracking_number),'') is not null or nullif(btrim(new.tracking_url),'') is not null) then
  insert into public.shipment_email_deliveries(shipment_id,order_id) values(new.id,new.order_id) on conflict do nothing;
 end if;
 return new;
end $$;
create trigger shipment_notice after insert or update of shipped_at,tracking_number,tracking_url,returned_at on public.shipments for each row execute function notai_private.queue_shipment_email();
revoke all on function notai_private.queue_shipment_email() from public,anon,authenticated;
create function public.claim_shipment_emails(p_order uuid default null) returns table(shipment uuid,order_id uuid,lease uuid,message jsonb,email text,order_number text,carrier text,tracking_number text,tracking_url text)
language plpgsql security definer set search_path='' as $$
begin
 -- Preserve uncertain deliveries for reconciliation once the provider's deduplication window expires.
 update public.shipment_email_deliveries d set state='review',lease=null,lease_until=null
 where d.state in ('pending','sending') and d.uncertain_since<=now()-interval '23 hours 50 minutes' and (d.lease_until is null or d.lease_until<now());
 return query with due as (
  select d.shipment_id from public.shipment_email_deliveries d where (p_order is null or d.order_id=p_order) and d.next_attempt<=now()
  and (d.state='pending' or (d.state='sending' and d.lease_until<now())) and (d.uncertain_since is null or d.uncertain_since>now()-interval '23 hours 50 minutes')
  order by d.next_attempt,d.shipment_id limit 12 for update skip locked
 ), jobs as (
  update public.shipment_email_deliveries d set state='sending',lease=gen_random_uuid(),lease_until=now()+interval '3 minutes',attempts=attempts+1 from due where d.shipment_id=due.shipment_id returning d.*
 )
 select j.shipment_id,j.order_id,j.lease,j.message,coalesce(nullif(o.contact_email,''),u.email)::text,o.order_number::text,s.carrier,s.tracking_number,s.tracking_url
 from jobs j join public.orders o on o.id=j.order_id join public.shipments s on s.id=j.shipment_id join public.profiles p on p.id=o.user_id left join auth.users u on u.id=p.auth_user_id;
end $$;
create function public.begin_shipment_email(p_shipment uuid,p_lease uuid,p_message jsonb) returns jsonb language sql security definer set search_path='' as $$
 update public.shipment_email_deliveries set message=coalesce(message,p_message),uncertain_since=coalesce(uncertain_since,now())
 where shipment_id=p_shipment and lease=p_lease and state='sending' and lease_until>now() returning message
$$;
revoke all on function public.claim_shipment_emails(uuid),public.begin_shipment_email(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.claim_shipment_emails(uuid),public.begin_shipment_email(uuid,uuid,jsonb) to service_role;

create function public.mark_printful_return(p_order uuid,p_package text,p_at timestamptz,p_reason text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update public.shipments set returned_at=p_at,return_reason=left(p_reason,500)
 where order_id=p_order and provider_shipment_id=p_package and p_package like 'printful:%' and returned_at is null;
 return found or exists(select from public.shipments where order_id=p_order and provider_shipment_id=p_package and returned_at is not null);
end $$;
revoke all on function public.mark_printful_return(uuid,text,timestamptz,text) from public,anon,authenticated;
grant execute on function public.mark_printful_return(uuid,text,timestamptz,text) to service_role;
