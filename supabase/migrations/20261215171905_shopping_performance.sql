-- Optional first-touch identifiers. Same opt-in lifecycle and 90-day pruning as growth_events.
alter table public.growth_events
 add column campaign text check(campaign is null or
  (event='visit' and length(campaign)<=70 and campaign ~ '^[a-z0-9]+(-[a-z0-9]+)*([.]ad[0-9]{1,3})?$')),
 add column idea_key text check(idea_key is null or
  (event='idea_used' and length(idea_key)<=94 and idea_key ~ '^([a-z0-9-]+|c:[a-z0-9-]+:[0-9]+:[0-9]+)$'));

-- Follow the same invoker / restricted private implementation pattern as Finance.
-- Deduplicate items, credits, and visits before aggregating money.
create function notai_private.shopping_performance(p_from date,p_to date,p_device text,p_source text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
   select v.session_id,v.campaign,i.idea_key
   from public.growth_events v left join public.growth_events i
     on i.session_id=v.session_id and i.event='idea_used'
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
   select a.order_id,coalesce(sum(l.amount_minor) filter(where l.kind in ('earn','reversal')),0) issued,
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
   from cohort c left join sales s using(session_id) group by c.session_id,c.campaign,c.idea_key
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
   'campaigns',coalesce((select jsonb_agg(a order by a.orders desc,a.visits desc,a.campaign) from campaigns a),'[]'::jsonb),
   'ideas',coalesce((select jsonb_agg(i order by i.visits desc,i.orders desc,i.idea_key) from ideas i),'[]'::jsonb),
   'stops',coalesce((select jsonb_object_agg(stage,n) from (select stage,count(*) n from stops group by stage) s),'{}'::jsonb)
 ) into result;
 return result;
end $$;

create function public.shopping_performance(p_from date,p_to date,p_device text default null,p_source text default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 select notai_private.shopping_performance(p_from,p_to,p_device,p_source);
$$;
revoke all on function public.shopping_performance(date,date,text,text),notai_private.shopping_performance(date,date,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.shopping_performance(date,date,text,text),notai_private.shopping_performance(date,date,text,text) to authenticated;
