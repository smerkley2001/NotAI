-- PROPOSED ADDITIVE MIGRATION: do not apply to hosted Supabase without review.
-- No historic order backfill. Existing shipment/owner mail pipelines are unchanged.
create table public.customer_email_preferences (
 profile_id uuid primary key references public.profiles(id) on delete cascade,
 checkout_reminders boolean not null default false, story_invitations boolean not null default false,
 unsubscribe_token uuid not null unique default gen_random_uuid(),
 updated_at timestamptz not null default now()
);
create table public.customer_email_jobs (
 id uuid primary key default gen_random_uuid(),
 event_key text not null unique, kind text not null check(kind in ('payment_confirmed','production_started','delivered','credit_earned','checkout_reminder','story_invite')),
 profile_id uuid not null references public.profiles(id),
 order_id uuid references public.orders(id) on delete cascade,
 credit_entry_id uuid references public.credit_ledger(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','sending','sent','review','cancelled')),
 created_at timestamptz not null default now(), next_attempt timestamptz not null default now(),
 lease uuid, lease_until timestamptz, first_attempt timestamptz, message jsonb,
 sent_at timestamptz, provider_id text
);
alter table public.customer_email_preferences enable row level security;
alter table public.customer_email_jobs enable row level security;
revoke all on public.customer_email_preferences,public.customer_email_jobs from public,anon,authenticated;
grant select,insert,update on public.customer_email_preferences,public.customer_email_jobs to service_role;
create index customer_email_due on public.customer_email_jobs(next_attempt) where state in ('pending','sending');
create index customer_email_profile on public.customer_email_jobs(profile_id,kind,created_at);
create function notai_private.queue_customer_order_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.payment_status='paid' and old.payment_status in ('pending','failed') then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id) values(new.id::text||':paid','payment_confirmed',new.user_id,new.id) on conflict(event_key) do nothing;
 end if;
 if new.fulfillment_status='in_production' and old.fulfillment_status is distinct from new.fulfillment_status then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id) values(new.id::text||':production','production_started',new.user_id,new.id) on conflict(event_key) do nothing;
 end if;
 if new.fulfillment_status='delivered' and old.fulfillment_status is distinct from new.fulfillment_status then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id) values(new.id::text||':delivered','delivered',new.user_id,new.id) on conflict(event_key) do nothing;
   if exists(select 1 from public.customer_email_preferences p where p.profile_id=new.user_id and p.story_invitations) then
     insert into public.customer_email_jobs(event_key,kind,profile_id,order_id,next_attempt) values(new.id::text||':story','story_invite',new.user_id,new.id,now()+interval '7 days') on conflict(event_key) do nothing;
   end if;
 end if;
 if new.stripe_session_id is not null and old.stripe_session_id is distinct from new.stripe_session_id and new.payment_status='pending'
    and exists(select 1 from public.customer_email_preferences p where p.profile_id=new.user_id and p.checkout_reminders) then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id,next_attempt) values(new.id::text||':reminder','checkout_reminder',new.user_id,new.id,now()+interval '18 hours') on conflict(event_key) do nothing;
 end if;
 return new;
end $$;
create trigger customer_order_mail after update of payment_status,fulfillment_status,stripe_session_id on public.orders for each row execute function notai_private.queue_customer_order_email();
create function notai_private.queue_customer_credit_email() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='earn' and new.amount_minor>0 then
  insert into public.customer_email_jobs(event_key,kind,profile_id,order_id,credit_entry_id) values(new.id::text||':credit','credit_earned',new.user_id,new.order_id,new.id) on conflict(event_key) do nothing;
 end if;
 return new;
end $$;
create trigger customer_credit_mail after insert on public.credit_ledger for each row execute function notai_private.queue_customer_credit_email();
revoke all on function notai_private.queue_customer_order_email(),notai_private.queue_customer_credit_email() from public,anon,authenticated;

-- Resolve recipient and current business state immediately before delivery.
-- Never send a credit email containing the other buyer's order details.
create function public.customer_email_context(p_job uuid,p_lease uuid) returns jsonb
language sql stable security definer set search_path='' as $$
select jsonb_build_object('id',j.id,'kind',j.kind,'email',u.email,'order_id',case when j.kind<>'credit_earned' then o.id end,
 'order_number',case when j.kind<>'credit_earned' then o.order_number end,
 'currency',case when j.kind='credit_earned' then c.currency else o.currency end,
 'amount_minor',case when j.kind='credit_earned' then c.amount_minor else o.total_minor end,
 'quantity',case when j.kind<>'credit_earned' then (select coalesce(sum(i.quantity),0) from public.order_items i where i.order_id=o.id) end,
 'unsubscribe_token',case when j.kind in ('checkout_reminder','story_invite') then p.unsubscribe_token end,
 'eligible',coalesce(pr.archived_at is null and u.id is not null and not u.is_anonymous and nullif(btrim(u.email),'') is not null
 and nullif(to_jsonb(u)->>'email_confirmed_at','') is not null
 and (case when nullif(to_jsonb(u)->>'banned_until','') is null then true else (to_jsonb(u)->>'banned_until')::timestamptz<now() end)
 and case j.kind
  when 'payment_confirmed' then o.user_id=j.profile_id and o.payment_status in ('paid','partially_refunded') and o.fulfillment_status<>'cancelled' and lower(o.contact_email)=lower(u.email)
  when 'production_started' then o.user_id=j.profile_id and o.payment_status in ('paid','partially_refunded') and o.fulfillment_status='in_production' and lower(o.contact_email)=lower(u.email)
  when 'delivered' then o.user_id=j.profile_id and o.payment_status in ('paid','partially_refunded') and o.fulfillment_status='delivered' and lower(o.contact_email)=lower(u.email)
  when 'credit_earned' then c.user_id=j.profile_id and c.kind='earn' and c.amount_minor>0 and not exists(select 1 from public.credit_ledger r where r.reverses_entry_id=c.id)
  when 'checkout_reminder' then p.checkout_reminders and p.updated_at<=j.created_at and o.user_id=j.profile_id and o.payment_status in ('pending','failed') and o.fulfillment_status='unfulfilled' and o.stripe_payment_intent is null
   and o.created_at>now()-interval '7 days' and not exists(select 1 from public.orders x where x.user_id=j.profile_id and x.created_at>o.created_at and x.payment_status in ('paid','partially_refunded','refunded'))
  when 'story_invite' then p.story_invitations and p.updated_at<=j.created_at and o.user_id=j.profile_id and o.payment_status in ('paid','partially_refunded') and o.fulfillment_status='delivered' and not exists(select 1 from public.customer_showcase s where s.order_id=o.id and s.state in ('pending','published'))
  else false end
 and (j.kind not in ('checkout_reminder','story_invite') or not exists(
   select 1 from public.customer_email_jobs x where x.profile_id=j.profile_id and x.kind=j.kind and x.id<>j.id
   and ((x.state='sent' and x.sent_at>now()-case when j.kind='story_invite' then interval '30 days' else interval '7 days' end)
      or (x.state='sending' and x.lease_until>now() and (x.created_at,x.id)<(j.created_at,j.id)))))
 ,false))
from public.customer_email_jobs j
join public.profiles pr on pr.id=j.profile_id left join auth.users u on u.id=pr.auth_user_id
left join public.orders o on o.id=j.order_id left join public.credit_ledger c on c.id=j.credit_entry_id
left join public.customer_email_preferences p on p.profile_id=j.profile_id
where j.id=p_job and j.lease=p_lease and j.state='sending' and j.lease_until>now()
$$;
create function public.claim_customer_email_jobs(p_order uuid default null,p_limit integer default 6) returns table(id uuid,lease uuid,message jsonb,first_attempt timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 update public.customer_email_jobs j set state='review',lease=null,lease_until=null
 where (p_order is null or j.order_id=p_order) and j.state in ('pending','sending')
 and j.first_attempt<=now()-interval '23 hours 50 minutes' and (j.lease_until is null or j.lease_until<=now());
 update public.customer_email_jobs j set state='cancelled',lease=null,lease_until=null
 where (p_order is null or j.order_id=p_order) and j.state in ('pending','sending') and j.first_attempt is null
 and j.created_at<now()-interval '21 days' and (j.lease_until is null or j.lease_until<=now());
 return query with due as (
  select j.id from public.customer_email_jobs j where (p_order is null or j.order_id=p_order)
  and j.next_attempt<=now() and (j.state='pending' or (j.state='sending' and j.lease_until<=now()))
  and (j.first_attempt is null or j.first_attempt>now()-interval '23 hours 50 minutes')
  order by j.next_attempt,j.id limit least(12,greatest(1,p_limit)) for update skip locked
 ), claimed as (
  update public.customer_email_jobs j set state='sending',lease=gen_random_uuid(),lease_until=now()+interval '3 minutes'
  from due where j.id=due.id returning j.id,j.lease,j.message,j.first_attempt
 )
 select c.id,c.lease,c.message,c.first_attempt from claimed c;
end $$;
create function public.customer_email_summary() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'state',state,'count',n) order by kind,state),'[]'::jsonb)
 from (select kind,state,count(*) n from public.customer_email_jobs group by kind,state) rows
$$;
revoke all on function public.customer_email_context(uuid,uuid),public.claim_customer_email_jobs(uuid,integer),public.customer_email_summary() from public,anon,authenticated;
grant execute on function public.customer_email_context(uuid,uuid),public.claim_customer_email_jobs(uuid,integer),public.customer_email_summary() to service_role;
