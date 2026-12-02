begin;

-- Print jobs are created in the same transaction that records payment.
-- No browser access: all reads and writes go through authenticated owner APIs.
create table public.order_print_jobs (
  order_id uuid primary key references public.orders(id),
  state text not null default 'pending' check(state in ('pending','processing','failed','ready')),
  renderer_version text not null default 'notai-print-v1',
  attempts integer not null default 0 check(attempts>=0),
  lease uuid, lease_until timestamptz,
  last_error text check(last_error is null or last_error='generation_failed'),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  ready_at timestamptz,
  check((state='processing')=(lease is not null and lease_until is not null)),
  check((state='ready')=(ready_at is not null))
);
create table public.order_print_files (
  order_id uuid not null references public.orders(id),
  shirt_id uuid not null references public.shirts(id),
  side text not null check(side in ('front','back')),
  format text not null check(format in ('png','svg')),
  storage_path text not null,
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text not null check(mime_type in ('image/png','image/svg+xml')),
  byte_length integer not null check(byte_length between 1 and 10485760),
  width_px integer not null check(width_px=3000),
  height_px integer not null check(height_px=3600),
  dpi integer not null check(dpi=300),
  renderer_version text not null,
  created_at timestamptz not null default now(),
  primary key(shirt_id,side,format)
);
create index order_print_files_order_id_idx on public.order_print_files(order_id);
alter table public.order_print_jobs enable row level security;
alter table public.order_print_files enable row level security;
revoke all on public.order_print_jobs,public.order_print_files from public,anon,authenticated;
grant select,insert,update on public.order_print_jobs to service_role;
grant select,insert on public.order_print_files to service_role;
create trigger print_file_immutable before update or delete on public.order_print_files
for each row execute function public.notai_immutable_record();

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('order-print-files','order-print-files',false,10485760,array['image/png','image/svg+xml'])
on conflict(id) do nothing;
-- Intentionally no storage.objects policies. The service role is the only writer/reader.

create function notai_private.queue_order_print_job() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.payment_status='paid' and new.fulfillment_status<>'cancelled' then
    insert into public.order_print_jobs(order_id) values(new.id) on conflict(order_id) do nothing;
  end if;
  return new;
end $$;
revoke all on function notai_private.queue_order_print_job() from public,anon,authenticated;
create trigger queue_paid_order_print_files after insert or update of payment_status on public.orders
for each row execute function notai_private.queue_order_print_job();
insert into public.order_print_jobs(order_id)
select id from public.orders where payment_status='paid' and fulfillment_status<>'cancelled'
on conflict(order_id) do nothing;

create function notai_private.preserve_shirt_print_identity() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if (new.qr_token,new.order_item_id,new.unit_number) is distinct from (old.qr_token,old.order_item_id,old.unit_number) then
    raise exception 'Shirt print identity is permanent';
  end if;
  return new;
end $$;
revoke all on function notai_private.preserve_shirt_print_identity() from public,anon,authenticated;
create trigger preserve_shirt_print_identity before update of qr_token,order_item_id,unit_number on public.shirts
for each row execute function notai_private.preserve_shirt_print_identity();

create function public.claim_order_print_job(p_order uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare o public.orders; j public.order_print_jobs; token uuid;
begin
  -- Always lock the order first, matching payment/refund processing.
  select * into o from public.orders where id=p_order for update;
  if o.id is null or o.payment_status<>'paid' or o.fulfillment_status='cancelled' then
    return jsonb_build_object('state','ineligible');
  end if;
  insert into public.order_print_jobs(order_id) values(p_order) on conflict(order_id) do nothing;
  select * into j from public.order_print_jobs where order_id=p_order for update;
  if j.state='ready' then return jsonb_build_object('state','ready');end if;
  if j.state='processing' and j.lease_until>now() then return jsonb_build_object('state','busy');end if;
  token:=gen_random_uuid();
  update public.order_print_jobs set state='processing',lease=token,lease_until=now()+interval '2 minutes',
    attempts=attempts+1,last_error=null,updated_at=now() where order_id=p_order;
  return jsonb_build_object('state','claimed','lease',token,'renderer_version',j.renderer_version);
end $$;
revoke all on function public.claim_order_print_job(uuid) from public,anon,authenticated;
grant execute on function public.claim_order_print_job(uuid) to service_role;

create function public.complete_order_print_job(p_order uuid,p_lease uuid,p_files jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare o public.orders; j public.order_print_jobs; expected integer;
begin
  select * into o from public.orders where id=p_order for update;
  select * into j from public.order_print_jobs where order_id=p_order for update;
  if o.id is null or o.payment_status<>'paid' or o.fulfillment_status='cancelled'
    or j.state is distinct from 'processing' or j.lease is distinct from p_lease or j.lease_until<=now() then
    raise exception 'Print job lease or paid order is no longer valid';
  end if;
  select sum(quantity) into expected from public.order_items where order_id=p_order;
  if expected is null or expected not between 1 and 10 or jsonb_typeof(p_files) is distinct from 'array'
    or jsonb_array_length(p_files)<>expected*4 then raise exception 'Incomplete print file manifest';end if;
  if (select count(*) from public.shirts s join public.order_items i on i.id=s.order_item_id where i.order_id=p_order)<>expected then
    raise exception 'Shirt count mismatch';
  end if;
  if exists(
    select 1 from jsonb_to_recordset(p_files) as f(shirt_id uuid,side text,format text,storage_path text,sha256 text,mime_type text,
      byte_length integer,width_px integer,height_px integer,dpi integer)
    left join public.shirts s on s.id=f.shirt_id left join public.order_items i on i.id=s.order_item_id
    where i.order_id is distinct from p_order or f.side is null or f.side not in ('front','back')
      or f.format is null or f.format not in ('svg','png') or f.sha256 is null or f.sha256 !~ '^[a-f0-9]{64}$'
      or f.storage_path is distinct from p_order::text||'/'||i.id::text||'/'||j.renderer_version||'/'||
        case when f.side='back' then s.id::text||'/' else '' end||f.side||'-'||f.sha256||'.'||f.format
      or f.mime_type is distinct from case when f.format='png' then 'image/png' else 'image/svg+xml' end
      or f.byte_length is null or f.byte_length not between 1 and 10485760
      or f.width_px is distinct from 3000 or f.height_px is distinct from 3600 or f.dpi is distinct from 300
  ) then raise exception 'Invalid print file manifest';end if;
  if (select count(distinct (f->>'shirt_id',f->>'side',f->>'format')) from jsonb_array_elements(p_files) f)<>expected*4 then
    raise exception 'Duplicate or missing shirt sides';
  end if;
  insert into public.order_print_files(order_id,shirt_id,side,format,storage_path,sha256,mime_type,byte_length,width_px,height_px,dpi,renderer_version)
    select p_order,f.shirt_id,f.side,f.format,f.storage_path,f.sha256,f.mime_type,f.byte_length,f.width_px,f.height_px,f.dpi,j.renderer_version
    from jsonb_to_recordset(p_files) as f(shirt_id uuid,side text,format text,storage_path text,sha256 text,mime_type text,
      byte_length integer,width_px integer,height_px integer,dpi integer);
  update public.order_print_jobs set state='ready',lease=null,lease_until=null,last_error=null,ready_at=now(),updated_at=now() where order_id=p_order;
end $$;
revoke all on function public.complete_order_print_job(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.complete_order_print_job(uuid,uuid,jsonb) to service_role;

create function public.fail_order_print_job(p_order uuid,p_lease uuid) returns void
language sql security invoker set search_path='' as $$
  update public.order_print_jobs set state='failed',lease=null,lease_until=null,last_error='generation_failed',updated_at=now()
  where order_id=p_order and state='processing' and lease=p_lease;
$$;
revoke all on function public.fail_order_print_job(uuid,uuid) from public,anon,authenticated;
grant execute on function public.fail_order_print_job(uuid,uuid) to service_role;
commit;
