-- Existing settlements, purchases and notification receipts stay intact.
-- Count reinstatements only within the referral they belong to.
CREATE OR REPLACE FUNCTION notai_private.shopping_performance(p_from date, p_to date, p_device text, p_source text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor uuid:=auth.uid(); result jsonb;
begin
 if actor is null or not exists(select 1 from public.shop_owners where auth_user_id=actor) then
   raise exception 'Owner access required.' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>89
 or (p_device is not null and p_device not in ('mobile','desktop'))
 or (p_source is not null and p_source not in ('direct','qr','paid','other','social','search')) then
   raise exception 'Invalid reporting period or segment.' using errcode='22023';
 end if;
 with cohort as (
   select v.session_id,v.campaign,i.idea_key,coalesce(f.session_id,v.session_id) first_id,
     case when f.session_id is null then v.campaign else f.campaign end first_campaign,
     coalesce(f.source,v.source) first_source
   from public.growth_events v left join public.growth_events i
     on i.session_id=v.session_id and i.event='idea_used'
   left join public.growth_events f on f.session_id=v.first_session_id and f.event='visit'
     and f.occurred_at between v.occurred_at-interval '24 hours' and v.occurred_at
   where v.event='visit' and v.occurred_at>=p_from::timestamp at time zone 'America/Chicago'
    and v.occurred_at<(p_to+1)::timestamp at time zone 'America/Chicago'
    and (p_device is null or v.device=p_device) and (p_source is null or v.source=p_source)
 ), ranked as (
   select m.id,m.created_at,m.net_revenue,m.credit_minor,m.contribution,m.refund_estimated,
    row_number() over(partition by o.user_id order by m.created_at,m.id)=1 first_purchase
   from notai_private.finance_order_metrics m join public.orders o on o.id=m.id
 ), shirts as (
   select i.order_id,coalesce(i.product_snapshot->>'provider_product_id',v.provider_product_id::text,'unknown') style,i.quantity
   from public.order_items i left join public.product_variants v on v.id=i.variant_id
 ), item_totals as (
   select order_id,case when count(distinct style)=1 then min(style) else 'mixed' end style,sum(quantity) quantity
   from shirts group by order_id
 ), rewards as (
   select a.order_id,coalesce(sum(l.amount_minor) filter(where l.kind in ('earn','reversal','adjustment')),0) issued,
    case when a.status in ('pending','awaiting_shipment','disputed') then a.reward_minor else 0 end pending
   from public.referral_attributions a left join public.credit_ledger l on l.attribution_id=a.id and l.currency='USD'
   where a.currency='USD' group by a.order_id,a.id
 ), credits as (
   select order_id,sum(issued) issued,sum(pending) pending from rewards group by order_id
 ), sales as (
   select r.*,coalesce(i.style,'unknown') style,coalesce(i.quantity,0) quantity,
     x.session_id,c.order_id is not null referred,coalesce(c.issued,0) issued,coalesce(c.pending,0) pending,
     case when not r.refund_estimated then r.contribution end margin
   from ranked r left join item_totals i on i.order_id=r.id
    left join credits c on c.order_id=r.id left join public.growth_order_sessions x on x.order_id=r.id
 ), shop as (
   select * from sales where created_at>=p_from::timestamp at time zone 'America/Chicago'
    and created_at<(p_to+1)::timestamp at time zone 'America/Chicago'
 ), summary as (
   select count(*) orders,coalesce(sum(net_revenue),0) revenue,count(*) filter(where margin is null) incomplete,
    case when count(margin)=count(*) then sum(margin) end contribution,
    count(*) filter(where first_purchase) new_customers,
    case when count(*) filter(where first_purchase and margin is null)=0
      then floor(avg(margin-issued-pending) filter(where first_purchase)) end first_order_limit,
    count(*) filter(where referred) qr_orders,coalesce(sum(net_revenue) filter(where referred),0) qr_revenue,
    coalesce(sum(issued),0) issued,coalesce(sum(pending),0) pending,coalesce(sum(credit_minor),0) redeemed,
    count(*) filter(where refund_estimated) estimated_refunds from shop
 ), styles as (
   select style,count(*) orders,sum(quantity) shirts,sum(net_revenue) revenue,
    case when count(margin)=count(*) then sum(margin) end contribution,
    count(*) filter(where margin is null) incomplete from shop group by style
 ), spend as (
   select substring(coalesce(orig.reference,e.reference) from '^\[campaign:([a-z0-9.-]{1,70})\]') campaign,
    sum(e.amount_minor) amount
   from notai_private.finance_entries e left join notai_private.finance_entries orig on orig.id=e.reverses_id
   where e.basis='actual' and e.category='opex_marketing' and e.currency='USD'
     and e.occurred_on between p_from and p_to group by 1
 ), tracked as (
   select c.*,count(s.id) orders,count(s.id) filter(where s.first_purchase) new_customers,
    coalesce(sum(s.net_revenue),0) revenue,
    case when count(s.margin)=count(s.id) then coalesce(sum(s.margin),0) end contribution
   from cohort c left join sales s using(session_id) group by c.session_id,c.campaign,c.idea_key,c.first_id,c.first_campaign,c.first_source
 ), origins as (
   select first_source as source,first_campaign as campaign,count(distinct first_id) visits,
     sum(orders) orders,sum(revenue) revenue
   from tracked group by first_source,first_campaign
 ), campaign_sales as (
   select campaign,count(*) visits,sum(orders) orders,sum(new_customers) new_customers,sum(revenue) revenue,
    case when count(contribution)=count(*) then sum(contribution) end contribution
   from tracked where campaign is not null group by campaign
 ), campaigns as (
   select coalesce(a.campaign,b.campaign) campaign,coalesce(a.visits,0) visits,coalesce(a.orders,0) orders,
    coalesce(a.new_customers,0) new_customers,coalesce(a.revenue,0) revenue,a.contribution,b.amount spend
   from campaign_sales a full join (select * from spend where campaign is not null and p_source is null and p_device is null) b using(campaign)
 ), ideas as (
   select idea_key,count(*) visits,sum(orders) orders,sum(revenue) revenue
   from tracked where idea_key is not null group by idea_key
 ), stops as (
   select t.session_id,case
    when t.orders>0 then 'paid'
    when exists(select 1 from public.growth_order_sessions x where x.session_id=t.session_id) then 'payment'
    when bool_or(e.event='checkout_view') then 'checkout'
    when bool_or(e.event='reviewed') then 'review'
    when bool_or(e.event='personalized') then 'personalized'
    when bool_or(e.event='design_started') then 'started'
    else 'visit' end stage
   from tracked t join public.growth_events e using(session_id) group by t.session_id,t.orders
 )
 select jsonb_build_object(
   'shop',(select to_jsonb(summary) from summary),
   'marketing',(select sum(amount) from spend),
   'untagged',(select sum(amount) from spend where campaign is null),
   'styles',coalesce((select jsonb_agg(s order by s.contribution desc nulls last,s.revenue desc,s.style) from styles s),'[]'::jsonb),
   'first_campaigns',coalesce((select jsonb_agg(a order by a.orders desc,a.visits desc,a.source,a.campaign) from origins a),'[]'::jsonb),
   'campaigns',coalesce((select jsonb_agg(a order by a.orders desc,a.visits desc,a.campaign) from campaigns a),'[]'::jsonb),
   'ideas',coalesce((select jsonb_agg(i order by i.visits desc,i.orders desc,i.idea_key) from ideas i),'[]'::jsonb),
   'stops',coalesce((select jsonb_object_agg(stage,n) from (select stage,count(*) n from stops group by stage) s),'{}'::jsonb)
 ) into result;
 return result;
end $function$;

CREATE OR REPLACE FUNCTION public.growth_impact(p_profile uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with recursive people(profile_id,depth,seen) as (
 select n.profile_id,1,array[p_profile,n.profile_id] from notai_private.network_people n where n.parent_id=p_profile
 union all select n.profile_id,p.depth+1,p.seen||n.profile_id from people p
 join public.profiles a on a.id=p.profile_id and a.network_visibility='public' and a.archived_at is null
 join notai_private.network_people n on n.parent_id=p.profile_id
 where p.depth<3 and not n.profile_id=any(p.seen)
), credits as (
 select currency,sum(amount_minor) balance,sum(case when kind in ('earn','reversal') or (kind='adjustment' and attribution_id is not null) then amount_minor else 0 end) earned from public.credit_ledger where user_id=p_profile group by currency
)
select jsonb_build_object(
 'direct',(select count(distinct profile_id) from people where depth=1),
 'connections',(select count(distinct profile_id) from people),
 'scans_90d',(select count(*) from public.growth_scan_days g join public.shirts s on s.id=g.shirt_id where g.wearer_id=p_profile and coalesce(s.wearer_id,s.user_id)=p_profile and g.scan_day>=(now() at time zone 'UTC')::date-89),
 'credits',coalesce((select jsonb_agg(jsonb_build_object('currency',currency,'balance',balance,'earned',earned)) from credits),'[]'::jsonb)
)
$function$;

CREATE OR REPLACE FUNCTION notai_private.my_referrals()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid:=notai_private.current_profile();begin
 return coalesce((select jsonb_agg(jsonb_build_object('status',
   case when a.status='awaiting_shipment' and exists(
     select from notai_private.referral_reviews h where h.attribution_id=a.id and h.state='pending'
   ) then 'under_review' else a.status end,'reward_minor',a.reward_minor,'currency',a.currency,'created_at',a.attributed_at) order by a.attributed_at desc) from public.referral_attributions a where a.referrer_id=owner_id),'[]');end $function$;

-- An earning may be reversed by attribution, without a reverses_entry_id link.
-- Keep a single message for the original earning and check the live balance.
CREATE OR REPLACE FUNCTION public.customer_email_context(p_job uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  when 'credit_earned' then c.user_id=j.profile_id and c.kind='earn' and c.amount_minor>0 and case when c.attribution_id is null then
    not exists(select 1 from public.credit_ledger r where r.reverses_entry_id=c.id)
   else exists(
     select 1 from public.referral_attributions a where a.id=c.attribution_id and a.status='qualified'
     and a.referrer_id=c.user_id and a.order_id=c.order_id and a.currency=c.currency
     and (select sum(l.amount_minor) from public.credit_ledger l where l.attribution_id=a.id
          and l.user_id=a.referrer_id and l.currency=a.currency and l.kind in ('earn','reversal','adjustment'))=c.amount_minor
   ) end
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
$function$;

-- Only the authenticated provider adapter or a verified store owner can confirm
-- a package. Serialize against shipment sync, returns and payment changes.
create function public.confirm_package_delivery(
  p_order uuid,p_shipment uuid,p_provider_key text,p_delivered_at timestamptz,p_owner uuid,p_tracking text
) returns text language plpgsql security definer set search_path='' as $$
declare o public.orders; s public.shipments; actor uuid; observed timestamptz;
begin
  select * into strict o from public.orders where id=p_order for update;
  if p_owner is not null then
    if p_provider_key is not null or p_shipment is null or p_delivered_at is not null or
       not exists(select from public.shop_owners where auth_user_id=p_owner) then raise exception 'Owner required' using errcode='42501'; end if;
    select id into actor from public.profiles where auth_user_id=p_owner and archived_at is null;
    observed:=now();
  else
    if p_shipment is not null or p_provider_key is null or p_provider_key !~ '^printful:[0-9]+:[0-9]+$'
       or p_delivered_at is null or p_delivered_at>now() then raise exception 'Invalid tracking confirmation';end if;
    observed:=p_delivered_at;
  end if;
  select * into strict s from public.shipments where order_id=o.id and user_id=o.user_id
    and ((p_owner is not null and id=p_shipment) or (p_owner is null and provider_shipment_id=p_provider_key)) for update;
  if s.returned_at is not null or s.shipped_at is null or s.shipped_at>observed
    or nullif(s.tracking_number,'') is distinct from nullif(p_tracking,'')
    or o.payment_status not in ('paid','partially_refunded') or o.fulfillment_status not in ('partially_shipped','shipped','delivered')
    or notai_private.dispute_hold(o.id) or exists(select from public.order_cancellations where order_id=o.id)
    or not exists(select from public.shipment_shirts where shipment_id=s.id)
    then return 'blocked';end if;
  if s.delivered_at is null then
    update public.shipments set delivered_at=observed where id=s.id;
    insert into public.order_events(order_id,actor_id,event_type,details)
      values(o.id,actor,'package_delivered',jsonb_build_object('shipment_id',s.id,'observed_at',observed,
        'source',case when p_owner is null then 'printful' else 'owner' end,'owner',p_owner));
  end if;
  if o.fulfillment_status='delivered' then return 'delivered';end if;
  if o.fulfillment_status='shipped'
    and not exists(select from public.shipments where order_id=o.id and (returned_at is not null or delivered_at is null))
    and (select count(*) from public.shirts sh join public.order_items i on i.id=sh.order_item_id where i.order_id=o.id)
      =(select sum(quantity) from public.order_items where order_id=o.id)
    and not exists(
      select from public.order_items i join public.shirts sh on sh.order_item_id=i.id
      where i.order_id=o.id and not exists(
        select from public.shipment_shirts ss join public.shipments pkg on pkg.id=ss.shipment_id
        where ss.shirt_id=sh.id and pkg.order_id=o.id and pkg.delivered_at is not null and pkg.returned_at is null
      )
    ) then
    update public.orders set fulfillment_status='delivered',updated_at=now() where id=o.id;
    return 'delivered';
  end if;
  return 'package_confirmed';
end $$;
revoke all on function public.confirm_package_delivery(uuid,uuid,text,timestamptz,uuid,text) from public,anon,authenticated;
grant execute on function public.confirm_package_delivery(uuid,uuid,text,timestamptz,uuid,text) to service_role;

-- Keep the original timestamps for the audit trail. A return takes priority
-- over a delivery scan, even when the notifications arrive out of order.
CREATE OR REPLACE FUNCTION public.mark_printful_return(p_order uuid, p_package text, p_at timestamp with time zone, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform 1 from public.orders where id=p_order for update;
 update public.shipments set returned_at=p_at,return_reason=left(p_reason,500)
 where order_id=p_order and provider_shipment_id=p_package and p_package like 'printful:%' and returned_at is null;
 if found then
   update public.orders set fulfillment_status='shipped',updated_at=now() where id=p_order and fulfillment_status='delivered';
   return true;
 end if;
 return exists(select from public.shipments where order_id=p_order and provider_shipment_id=p_package and returned_at is not null);
end $function$;

-- A delayed carrier update can fill in history without announcing a stale delivery.
CREATE OR REPLACE FUNCTION notai_private.queue_customer_order_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if new.payment_status='paid' and old.payment_status in ('pending','failed') then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id) values(new.id::text||':paid','payment_confirmed',new.user_id,new.id) on conflict(event_key) do nothing;
 end if;
 if new.fulfillment_status='in_production' and old.fulfillment_status is distinct from new.fulfillment_status then
   insert into public.customer_email_jobs(event_key,kind,profile_id,order_id) values(new.id::text||':production','production_started',new.user_id,new.id) on conflict(event_key) do nothing;
 end if;
 if new.fulfillment_status='delivered' and old.fulfillment_status is distinct from new.fulfillment_status
    and coalesce((select max(delivered_at) from public.shipments where order_id=new.id),now())>=now()-interval '48 hours' then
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
end $function$;

-- Timestamp the last request at the database boundary. A reservation can be
-- older than its first provider call, and an idempotent replay can be later.
alter table public.orders add column checkout_requested_at timestamptz;
create function notai_private.stamp_checkout_request() returns trigger
language plpgsql set search_path='' as $$
begin
  new.checkout_requested_at:=case when new.checkout_session_requested then clock_timestamp() end;
  return new;
end $$;
revoke all on function notai_private.stamp_checkout_request() from public,anon,authenticated;
create trigger checkout_request_time before update of checkout_session_requested on public.orders
  for each row execute function notai_private.stamp_checkout_request();

-- The owner has checked Stripe's log. The server also completed fresh session
-- and intent listings. Never infer expiry just from elapsed time.
create function public.release_missing_checkout(p_order uuid,p_generation integer,p_requested timestamptz,p_owner uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare o public.orders; attempt uuid:=gen_random_uuid();
begin
  if not exists(select from public.shop_owners where auth_user_id=p_owner) then
    raise exception 'Owner required' using errcode='42501';
  end if;
  select * into strict o from public.orders where id=p_order for update;
  if o.payment_status<>'pending' or o.fulfillment_status<>'unfulfilled' or o.checkout_generation is distinct from p_generation
    or o.stripe_session_id is not null or o.stripe_payment_intent is not null or not o.checkout_session_requested
    or o.checkout_requested_at is distinct from p_requested or p_requested is null or p_requested>now()-interval '25 hours'
    or coalesce(o.checkout_reopened_at,o.created_at)>now()-interval '25 hours'
    or o.checkout_lease_until>now() or exists(select from public.payment_events where order_id=o.id and event_type not in ('expired','checkout.session.expired'))
    or exists(select from public.shipments where order_id=o.id) or exists(select from public.order_cancellations where order_id=o.id)
    or notai_private.dispute_hold(o.id) then return false;end if;
  update public.orders set checkout_attempt_id=attempt where id=o.id;
  if not notai_private.finish_checkout_attempt(o.id,attempt,true,null) then raise exception 'Reservation changed';end if;
  insert into public.order_events(order_id,event_type,details) values(o.id,'checkout_absence_verified',
    jsonb_build_object('owner',p_owner,'generation',p_generation,'last_requested',p_requested));
  return true;
end $$;
revoke all on function public.release_missing_checkout(uuid,integer,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.release_missing_checkout(uuid,integer,timestamptz,uuid) to service_role;
