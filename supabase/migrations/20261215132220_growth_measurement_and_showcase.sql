-- PROPOSED ADDITIVE MIGRATION: review/approve before applying to hosted Supabase.
-- All new records are service-only. No existing policy, table, payment or QR contract is changed.
create table public.growth_events (
 session_id uuid not null, event text not null check(event in ('visit','design_started','personalized','reviewed','checkout_view','idea_used','ai_used')),
 occurred_at timestamptz not null default now(),
 device text not null check(device in ('mobile','desktop')),
 source text not null check(source in ('direct','qr','search','social','paid','other')),
 style integer check(style in (71,12,438)), color text check(color in ('black','charcoal','navy','white','red','royal','sport-grey','forest-green')),
 size text check(size in ('XS','S','M','L','XL','2XL','3XL','4XL','5XL')),
 occasion boolean not null default false,
 primary key(session_id,event)
);
create index growth_events_occurred on public.growth_events(occurred_at,event);
create table public.growth_order_sessions (
 order_id uuid primary key references public.orders(id) on delete cascade,
 session_id uuid not null, opened_at timestamptz not null default now()
);
create index growth_order_session on public.growth_order_sessions(session_id);
create table public.growth_scan_days (
 shirt_id uuid not null references public.shirts(id) on delete cascade,
 wearer_id uuid not null references public.profiles(id),
 scan_day date not null default (now() at time zone 'UTC')::date,
 session_digest text not null check(session_digest ~ '^[a-f0-9]{64}$'),
 primary key(shirt_id,wearer_id,scan_day,session_digest)
);
create index growth_scan_wearer on public.growth_scan_days(wearer_id,scan_day);
create table public.growth_rate_limits (
 bucket text primary key, hits integer not null check(hits>0), expires_at timestamptz not null
);
create table public.customer_showcase (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null unique references public.orders(id) on delete cascade,
 profile_id uuid not null references public.profiles(id),
 display_name text not null default '' check(char_length(display_name)<=60),
 story text not null default '' check(char_length(story)<=600),
 photo_png text check(char_length(photo_png)<=800000),
 consent_at timestamptz,
 state text not null default 'pending' check(state in ('pending','published','rejected','withdrawn')),
 submitted_at timestamptz not null default now(), reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id) on delete set null,
 review_note text not null default '' check(char_length(review_note)<=300),
 version integer not null default 1 check(version>0),
 check(state='withdrawn' or (photo_png is not null and consent_at is not null and char_length(story)>0))
);
create index customer_showcase_queue on public.customer_showcase(state,submitted_at desc,id);
alter table public.growth_events enable row level security;
alter table public.growth_order_sessions enable row level security;
alter table public.growth_scan_days enable row level security;
alter table public.growth_rate_limits enable row level security;
alter table public.customer_showcase enable row level security;
revoke all on public.growth_events,public.growth_order_sessions,public.growth_scan_days,public.growth_rate_limits,public.customer_showcase from public,anon,authenticated;
grant select,insert,update,delete on public.growth_events,public.growth_order_sessions,public.growth_scan_days,public.growth_rate_limits,public.customer_showcase to service_role;
create function public.consume_growth_budget(p_bucket text,p_limit integer) returns boolean
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 if p_bucket !~ '^[a-f0-9]{64}$' or p_limit not between 1 and 20000 then return false;end if;
 insert into public.growth_rate_limits(bucket,hits,expires_at) values(p_bucket,1,now()+interval '1 hour')
 on conflict(bucket) do update set hits=growth_rate_limits.hits+1
 where growth_rate_limits.hits<p_limit returning hits into n;
 return n is not null;
end $$;
create function public.growth_report(p_from date,p_to date,p_device text default null,p_source text default null) returns jsonb
language sql stable security invoker set search_path='' as $$
with cohort as (
 select session_id,device,source from public.growth_events
 where event='visit' and occurred_at >= (p_from::timestamp at time zone 'America/Chicago')
 and occurred_at < ((p_to+1)::timestamp at time zone 'America/Chicago')
 and p_to>=p_from and p_to-p_from<=89
 and (p_device is null or device=p_device) and (p_source is null or source=p_source)
), steps as (
 select e.event,count(*)::integer n from public.growth_events e join cohort c using(session_id)
 group by e.event
), checkout as (
 select count(distinct x.session_id)::integer opened,
 count(distinct x.session_id) filter(where o.payment_status in ('paid','partially_refunded','refunded'))::integer purchased,
 count(distinct o.id) filter(where o.payment_status in ('paid','partially_refunded','refunded'))::integer confirmed_orders
 from public.growth_order_sessions x join cohort c using(session_id) join public.orders o on o.id=x.order_id
), reviews as (
 select e.style,e.color,e.size,e.occasion from public.growth_events e join cohort c using(session_id) where e.event='reviewed'
)
select jsonb_build_object('sessions',(select count(*) from cohort),
 'steps',coalesce((select jsonb_object_agg(event,n) from steps),'{}'::jsonb),
 'opened',(select opened from checkout),'purchased',(select purchased from checkout),'confirmed_orders',(select confirmed_orders from checkout),
 'styles',coalesce((select jsonb_object_agg(style,n) from (select style,count(*) n from reviews where style is not null group by style) s),'{}'::jsonb),
 'colors',coalesce((select jsonb_object_agg(color,n) from (select color,count(*) n from reviews where color is not null group by color) s),'{}'::jsonb),
 'sizes',coalesce((select jsonb_object_agg(size,n) from (select size,count(*) n from reviews where size is not null group by size) s),'{}'::jsonb),
 'occasion_reviews',(select count(*) from reviews where occasion),
 'devices',coalesce((select jsonb_object_agg(device,n) from (select device,count(*) n from cohort group by device) s),'{}'::jsonb),
 'sources',coalesce((select jsonb_object_agg(source,n) from (select source,count(*) n from cohort group by source) s),'{}'::jsonb),
 'as_of',now())
$$;
-- Counts follow the same privacy rule and three-level depth as existing my_network().
create function public.growth_impact(p_profile uuid) returns jsonb
language sql stable security definer set search_path='' as $$
with recursive people(profile_id,depth,seen) as (
 select n.profile_id,1,array[p_profile,n.profile_id] from notai_private.network_people n where n.parent_id=p_profile
 union all select n.profile_id,p.depth+1,p.seen||n.profile_id from people p
 join public.profiles a on a.id=p.profile_id and a.network_visibility='public' and a.archived_at is null
 join notai_private.network_people n on n.parent_id=p.profile_id
 where p.depth<3 and not n.profile_id=any(p.seen)
), credits as (
 select currency,sum(amount_minor) balance,sum(case when kind in ('earn','reversal') then amount_minor else 0 end) earned from public.credit_ledger where user_id=p_profile group by currency
)
select jsonb_build_object(
 'direct',(select count(distinct profile_id) from people where depth=1),
 'connections',(select count(distinct profile_id) from people),
 'scans_90d',(select count(*) from public.growth_scan_days g join public.shirts s on s.id=g.shirt_id where g.wearer_id=p_profile and coalesce(s.wearer_id,s.user_id)=p_profile and g.scan_day>=(now() at time zone 'UTC')::date-89),
 'credits',coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'balance',balance,'earned',earned)) from credits),'[]'::jsonb)
)
$$;
-- Service-only projection; private photo bytes are fetched separately and never part of a public list.
create view public.growth_public_showcase with (security_invoker=true) as
 select s.id,s.display_name,s.story,s.reviewed_at
 from public.customer_showcase s join public.profiles p on p.id=s.profile_id join public.orders o on o.id=s.order_id
 where s.state='published' and s.consent_at is not null and p.archived_at is null
 and o.user_id=s.profile_id and o.fulfillment_status='delivered' and o.payment_status in ('paid','partially_refunded');
revoke all on public.growth_public_showcase from public,anon,authenticated;
grant select on public.growth_public_showcase to service_role;
create function public.prune_growth_records() returns void language sql security invoker set search_path='' as $$
 delete from public.growth_events where occurred_at<now()-interval '90 days';
 delete from public.growth_order_sessions where opened_at<now()-interval '90 days';
 delete from public.growth_scan_days where scan_day<(now() at time zone 'UTC')::date-89;
 delete from public.growth_rate_limits where expires_at<now();
$$;
revoke all on function public.consume_growth_budget(text,integer),public.growth_report(date,date,text,text),public.growth_impact(uuid),public.prune_growth_records() from public,anon,authenticated;
grant execute on function public.consume_growth_budget(text,integer),public.growth_report(date,date,text,text),public.growth_impact(uuid),public.prune_growth_records() to service_role;

-- Public eligibility and photo selection must be checked atomically.
create function public.growth_showcase_photo(p_id uuid) returns text language sql stable security invoker set search_path='' as $$
 select s.photo_png from public.customer_showcase s join public.growth_public_showcase v on v.id=s.id where s.id=p_id
$$;
revoke all on function public.growth_showcase_photo(uuid) from public,anon,authenticated;
grant execute on function public.growth_showcase_photo(uuid) to service_role;
