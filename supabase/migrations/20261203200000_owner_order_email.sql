-- One private delivery per shop owner at the time payment is confirmed.
create table public.owner_order_emails (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  owner_id uuid not null references public.shop_owners(auth_user_id) on delete cascade,
  unique (order_id, owner_id),
  state text not null default 'pending' check (state in ('pending','sending','sent','review')),
  next_attempt timestamptz not null default now(),
  lease uuid, lease_until timestamptz, first_attempt timestamptz,
  message jsonb, sent_at timestamptz, provider_id text
);
alter table public.owner_order_emails enable row level security;
revoke all on public.owner_order_emails from public, anon, authenticated;
grant select, update on public.owner_order_emails to service_role;
create index owner_order_emails_due on public.owner_order_emails(next_attempt) where state in ('pending','sending');

create function notai_private.queue_owner_order_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.owner_order_emails(order_id,owner_id)
    select new.id, o.auth_user_id from public.shop_owners o on conflict (order_id,owner_id) do nothing;
  return new;
end $$;
create trigger order_paid_owner_email after update of payment_status on public.orders
  for each row when (new.payment_status='paid' and old.payment_status in ('pending','failed'))
  execute function notai_private.queue_owner_order_email();
revoke all on function notai_private.queue_owner_order_email() from public,anon,authenticated;

create function public.claim_owner_order_emails(p_order uuid default null)
returns table(id uuid, lease uuid, message jsonb, first_attempt timestamptz, email text, order_id uuid,
              order_number text, currency text, total_minor bigint, quantity bigint)
language plpgsql security definer set search_path='' as $$
begin
  -- An uncertain send outside Resend's deduplication window needs a delivery-log check.
  update public.owner_order_emails d set state='review',lease=null,lease_until=null
   where (p_order is null or d.order_id=p_order) and d.state in ('pending','sending')
     and d.first_attempt<=now()-interval '23 hours 50 minutes' and (d.lease_until is null or d.lease_until<=now());
  return query with due as (
    select d.id from public.owner_order_emails d
     where (p_order is null or d.order_id=p_order) and d.next_attempt<=now()
       and (d.state='pending' or (d.state='sending' and d.lease_until<=now()))
       and (d.first_attempt is null or d.first_attempt>now()-interval '23 hours 50 minutes')
     order by d.next_attempt,d.id limit 12 for update skip locked
  ), jobs as (
    update public.owner_order_emails d set state='sending',lease=gen_random_uuid(),lease_until=now()+interval '3 minutes'
      from due where due.id=d.id returning d.*
  )
  select j.id,j.lease,j.message,j.first_attempt,nullif(btrim(u.email),'')::text,o.id,o.order_number::text,o.currency::text,o.total_minor::bigint,
    (select coalesce(sum(i.quantity),0)::bigint from public.order_items i where i.order_id=o.id)
    from jobs j join auth.users u on u.id=j.owner_id join public.orders o on o.id=j.order_id;
end $$;
revoke all on function public.claim_owner_order_emails(uuid) from public,anon,authenticated;
grant execute on function public.claim_owner_order_emails(uuid) to service_role;
