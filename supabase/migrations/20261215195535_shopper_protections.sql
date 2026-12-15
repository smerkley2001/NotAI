-- Retain existing purchases, designs and earned rewards. No customer rows are rewritten.
-- Both a new cancellation and Printful approval take the same order lock.
create unique index buyer_requests_per_kind on public.order_events
  (order_id,((details->>'reason')='cancel')) where event_type='buyer_review_requested';

create function notai_private.guard_buyer_request() returns trigger
language plpgsql security definer set search_path='' as $$
declare purchase public.orders;
begin
  if tg_op='UPDATE' and old.event_type='buyer_review_requested' and old.details->>'reason'='cancel' then
    select * into purchase from public.orders where id=old.order_id for update;
    if new.event_type is distinct from 'buyer_review_answered' or new.order_id is distinct from old.order_id
      or new.details->>'reason' is distinct from 'cancel'
      or new.details->>'decision' is distinct from (case when purchase.fulfillment_status='cancelled' then 'cancelled' else 'declined' end)
      or nullif(btrim(new.details->>'reply'),'') is null then
      raise exception 'Confirm the cancellation decision against the current order.';
    end if;
  elsif new.event_type='buyer_review_requested' then
    select * into purchase from public.orders where id=new.order_id for update;
    if purchase.id is null or purchase.user_id is distinct from new.actor_id
       or purchase.payment_status not in ('paid','partially_refunded','refunded') then raise exception 'Check the order status.';end if;
    if new.details->>'reason'='cancel' and (purchase.fulfillment_status<>'unfulfilled'
        or purchase.payment_status='refunded' or exists(select 1 from public.printful_submissions
          where order_id=new.order_id and (submitted_at is not null or approved_at is not null))) then
      raise exception 'This order is no longer open for cancellation.';
    end if;
  end if;
  return new;
end $$;
revoke all on function notai_private.guard_buyer_request() from public,anon,authenticated;
create trigger guard_buyer_request before insert or update of event_type,details on public.order_events
 for each row execute function notai_private.guard_buyer_request();

CREATE OR REPLACE FUNCTION public.claim_reviewed_printful(p_order uuid, p_owner uuid, p_quote uuid, p_hash text, p_loss bigint, p_provider bigint DEFAULT NULL::bigint, p_updated bigint DEFAULT NULL::bigint, p_minor bigint DEFAULT NULL::bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare margin jsonb; claim jsonb; net bigint;
begin
  perform 1 from public.orders where id=p_order for update;
  if exists(select 1 from public.order_events where order_id=p_order and event_type='buyer_review_requested' and details->>'reason'='cancel') then
    raise exception 'Review the cancellation request before approving production.';
  end if;
  perform 1 from public.printful_submissions where order_id=p_order for update;
  margin:=public.review_fulfillment_margin(p_order,p_quote);
  net:=(margin->>'net')::bigint;
  if net<0 and p_loss is distinct from -net then raise exception 'Review and confirm the projected loss before approval';end if;
  if p_provider is null then claim:=public.claim_printful_approval(p_order,p_owner,p_quote,p_hash);
  else perform public.claim_printful_retry(p_order,p_provider,p_updated,p_hash,p_minor,p_quote,p_owner);claim:='true';end if;
  if net<0 then insert into public.order_events(order_id,event_type,details)
    values(p_order,'fulfillment_loss_accepted',margin||jsonb_build_object('owner',p_owner,'quote',p_quote));end if;
  return claim;
end $function$
;

-- Enforce new saves even when the client is out of date. Leave prior print snapshots intact.
create function notai_private.visible_text(value text) returns boolean
language sql immutable set search_path='' as $$
  select coalesce(value !~ U&'[[:cntrl:]\00ad\034f\0600-\0605\061c\06dd\070f\0890-\0891\08e2\115f-\1160\17b4-\17b5\180b-\180f\200b-\200f\2028-\202e\2060-\206f\2800\3164\fe00-\fe0f\feff\ffa0\fff0-\fffb\+01bca0-\+01bca3\+01d173-\+01d17a\+0e0000-\+0e0fff]'
    and value ~ U&'[^[:space:]\00a0\0300-\036f\0483-\0489\0591-\05bd\064b-\065f\1680\1ab0-\1aff\1dc0-\1dff\2000-\200a\202f\205f\20d0-\20ff\3000\fe20-\fe2f]',false)
$$;
revoke all on function notai_private.visible_text(text) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION notai_private.save_design(p_design_id uuid, p_expected_revision integer, p_name text, p_design jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare owner_id uuid; target_id uuid; current_revision integer; new_revision uuid;
 selected_style integer; selected_size text;
begin
 owner_id:=notai_private.current_profile();
 if not notai_private.visible_text(p_name) or not notai_private.visible_text(p_design->>'line1')
    or (p_design->>'line2'<>'' and not notai_private.visible_text(p_design->>'line2')) then
   raise exception 'Use visible wording and a design name without hidden formatting.' using errcode='22023';
 end if;
 if p_name is null or length(btrim(p_name)) not between 1 and 120 then raise exception 'Name must be 1–120 characters'; end if;
 if jsonb_typeof(p_design) is distinct from 'object'
 or jsonb_typeof(p_design->'line1') is distinct from 'string' or p_design->>'line1' is null or length(p_design->>'line1')>32
 or jsonb_typeof(p_design->'line2') is distinct from 'string' or p_design->>'line2' is null or length(p_design->>'line2')>32
 or p_design->>'icon_key' is null or p_design->>'icon_key' not in ('soccer','volleyball','basketball','guitar','art','paw','books','star','heart','gaming','tree')
 or p_design->>'font_key' is null or p_design->>'font_key' not in ('modern','classic','tech-mono','friendly','clean')
 or p_design->>'shirt_color' is null or p_design->>'shirt_color' not in ('charcoal','black','navy','white','red','royal','sport-grey','forest-green')
 or p_design->>'accent_color' is null or p_design->>'accent_color' !~ '^#[0-9A-Fa-f]{6}$'
 then raise exception 'Invalid personalization'; end if;
 if p_design->>'preferred_style' is not null then
   if p_design->>'preferred_style' not in ('12','71','438') then raise exception 'Unknown shirt style'; end if;
   selected_style:=(p_design->>'preferred_style')::integer;
 end if;
 selected_size:=p_design->>'preferred_size';
 if selected_size not in ('XS','S','M','L','XL','2XL','3XL','4XL','5XL') then raise exception 'Unknown shirt size'; end if;
 if p_design_id is null then
  if p_expected_revision is distinct from 0 then raise exception 'New design must start at revision 0'; end if;
  insert into public.designs(user_id,name) values(owner_id,btrim(p_name)) returning id into target_id;
  current_revision:=0;
 else
  select id into target_id from public.designs where id=p_design_id and user_id=owner_id and archived_at is null for update;
  if target_id is null then raise exception 'Design not found' using errcode='42501'; end if;
  select coalesce(max(revision_number),0) into current_revision from public.design_revisions where design_id=target_id;
  if p_expected_revision is distinct from current_revision then raise exception 'Design changed in another tab; reload or save a copy' using errcode='40001'; end if;
  select coalesce(selected_style,r.preferred_style),coalesce(selected_size,r.preferred_size)
  into selected_style,selected_size from public.design_revisions r
  where r.design_id=target_id and r.revision_number=current_revision;
  update public.designs set name=btrim(p_name),updated_at=now() where id=target_id;
 end if;
 insert into public.design_revisions(design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color,format_version,layout,occasion,preferred_style,preferred_size)
 values(target_id,owner_id,current_revision+1,p_design->>'line1',p_design->>'line2',p_design->>'icon_key',p_design->>'font_key',p_design->>'accent_color',p_design->>'shirt_color',1,'{}',notai_private.occasion_snapshot(p_design),selected_style,selected_size)
 returning id into new_revision;
 return jsonb_build_object('design_id',target_id,'revision_id',new_revision,'revision_number',current_revision+1);
end $function$
;

-- A new paid campaign keeps the original opted-in visit. Previous orders keep their own session.
alter table public.growth_events add column first_session_id uuid;
alter table public.growth_events add constraint measurement_origin_only_on_paid_visit
 check(first_session_id is null or (event='visit' and source='paid' and campaign is not null and session_id<>first_session_id));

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
end $function$
;

-- Full-day reservations count attempts, including timeouts. They are estimates, not invoices.
create table notai_private.shop_limits(
 singleton boolean primary key default true check(singleton),
 ai_limit integer not null default 500 check(ai_limit between 0 and 100000),
 wording_cost integer not null default 5 check(wording_cost>0),
 image_cost integer not null default 40 check(image_cost>0),
 changed_by uuid, changed_at timestamptz not null default now()
);
insert into notai_private.shop_limits(singleton) values(true);
create table notai_private.shop_usage(
 day date primary key,
 ai_spend integer not null default 0,
 codes integer not null default 0,
 step_up integer not null default 0,
 blocked integer not null default 0
);
alter table notai_private.shop_limits enable row level security;
alter table notai_private.shop_usage enable row level security;
revoke all on notai_private.shop_limits,notai_private.shop_usage from public,anon,authenticated;
-- Count attempts already made on rollout day without altering the original records.
insert into notai_private.shop_usage(day,ai_spend)
 select (now() at time zone 'America/Chicago')::date,
 coalesce(sum(case when model like 'image:%' then l.image_cost else l.wording_cost end),0)
 from notai_private.ai_requests cross join notai_private.shop_limits l
 where created_at>=date_trunc('day',now() at time zone 'America/Chicago') at time zone 'America/Chicago';

create function notai_private.reserve_ai_cost() returns trigger
language plpgsql security definer set search_path='' as $$
declare limits notai_private.shop_limits; cost integer; today date:=(now() at time zone 'America/Chicago')::date;
begin
 select * into strict limits from notai_private.shop_limits where singleton for share;
 cost:=case when new.model like 'image:%' then limits.image_cost else limits.wording_cost end;
 insert into notai_private.shop_usage(day) values(today) on conflict do nothing;
 update notai_private.shop_usage set ai_spend=ai_spend+cost where day=today and ai_spend+cost<=limits.ai_limit;
 if not found then raise exception 'Daily AI allowance reached' using errcode='PT429'; end if;
 return new;
end $$;
revoke all on function notai_private.reserve_ai_cost() from public,anon,authenticated;
create trigger reserve_ai_cost before insert on notai_private.ai_requests
 for each row execute function notai_private.reserve_ai_cost();

-- Retain the original four HMAC buckets and one-hour expiry. No addresses, IPs or codes in reporting.
create function public.reserve_signin_code(p_ip text,p_minute text,p_recipient text,p_global text)
returns text language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Chicago')::date; outcome text:='allow';
begin
 if not public.consume_growth_budget(p_ip,12) then outcome:='blocked';
 elsif (select hits from public.growth_rate_limits where bucket=p_ip)>6 then outcome:='password';
 elsif not public.consume_growth_budget(p_minute,1) or not public.consume_growth_budget(p_recipient,4)
   or not public.consume_growth_budget(p_global,180) then outcome:='blocked';
 end if;
 insert into notai_private.shop_usage(day,codes,step_up,blocked)
   values(today,(outcome='allow')::int,(outcome='password')::int,(outcome='blocked')::int)
 on conflict(day) do update set codes=shop_usage.codes+excluded.codes,
    step_up=shop_usage.step_up+excluded.step_up,blocked=shop_usage.blocked+excluded.blocked;
 return outcome;
end $$;
revoke all on function public.reserve_signin_code(text,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_signin_code(text,text,text,text) to service_role;

-- Never copy a shipping address into the review table or expose a risk reason to shoppers.
create table notai_private.referral_reviews(
 attribution_id uuid primary key references public.referral_attributions(id),
 reason text not null check(reason in ('address','velocity')),
 state text not null default 'pending' check(state in ('pending','approved','declined','voided')),
 created_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid,
 note text check(length(note) between 1 and 300)
);
alter table notai_private.referral_reviews enable row level security;
revoke all on notai_private.referral_reviews from public,anon,authenticated;
create index referral_reviews_pending on notai_private.referral_reviews(created_at,attribution_id) where state='pending';
create function notai_private.address_key(value jsonb) returns text
language sql immutable strict set search_path='' as $$
 with parts as (select coalesce(value->'address',value) as x)
 select nullif(regexp_replace(lower(x->>'line1'),'[^[:alnum:]]','','g'),'')||'/'||
        regexp_replace(lower(coalesce(x->>'line2','')),'[^[:alnum:]]','','g')||'/'||
        nullif(regexp_replace(lower(x->>'postal_code'),'[^[:alnum:]]','','g'),'')||'/'||
        nullif(lower(btrim(x->>'country')),'') from parts
$$;
revoke all on function notai_private.address_key(jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION notai_private.settle_referral(p_order uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders; a public.referral_attributions; posted bigint; entries integer; target bigint:=0; next_status text;
  review_state text; flag text;
begin
  select * into o from public.orders where id=p_order for update;
  select * into a from public.referral_attributions where order_id=p_order for update;
  if a.id is null or a.status in ('pending','rejected') then return; end if;
  select coalesce(sum(amount_minor),0),count(*) into posted,entries from public.credit_ledger where attribution_id=a.id;
  if o.refunded_minor>0 or exists(select from public.order_disputes where order_id=p_order and status='lost') then
    next_status:='reversed';
  elsif notai_private.dispute_hold(p_order) then next_status:='disputed';
  elsif o.payment_status='paid' and (o.fulfillment_status in ('shipped','delivered') or a.qualified_at is not null) then
    next_status:='qualified'; target:=a.reward_minor;
  else next_status:='awaiting_shipment';
  end if;
  if next_status='reversed' then
    update notai_private.referral_reviews set state='voided',decided_at=now()
      where attribution_id=a.id and state='pending';
  end if;
  -- Only a first positive earning can be held. Refunds and reversals always go through.
  if target>0 and entries=0 and a.qualified_at is null then
    perform pg_advisory_xact_lock(hashtextextended(a.referrer_id::text,0));
    select state into review_state from notai_private.referral_reviews where attribution_id=a.id;
    if review_state is null then
      if exists(select 1 from public.orders previous where previous.user_id=a.referrer_id
         and previous.payment_status in ('paid','partially_refunded')
         and notai_private.address_key(previous.shipping_address)=notai_private.address_key(o.shipping_address))
        then flag:='address';
      elsif (select count(*) from public.referral_attributions b
          where b.referrer_id=a.referrer_id and b.id<>a.id and
            (b.qualified_at>now()-interval '24 hours' or exists(
              select 1 from notai_private.referral_reviews h where h.attribution_id=b.id and h.created_at>now()-interval '24 hours'
            )))>=2 then flag:='velocity';
      end if;
      if flag is not null then
        insert into notai_private.referral_reviews(attribution_id,reason) values(a.id,flag);
        review_state:='pending';
      end if;
    end if;
    if review_state='pending' then next_status:='awaiting_shipment';target:=0;
    elsif review_state in ('declined','voided') then next_status:='rejected';target:=0;
    end if;
  end if;
  if target<>posted then
    perform pg_advisory_xact_lock(hashtextextended(a.referrer_id::text,0));
    insert into public.credit_ledger(user_id,currency,amount_minor,kind,order_id,attribution_id,idempotency_key)
      values(a.referrer_id,a.currency,target-posted,case when target<posted then 'reversal' when entries=0 then 'earn' else 'adjustment' end,
             o.id,a.id,'referral-settle:'||a.id||':'||entries);
  end if;
  update public.referral_attributions set status=next_status,
    qualified_at=case when next_status='qualified' then coalesce(qualified_at,now()) else qualified_at end where id=a.id;
  update public.network_edges set hidden_at=case when next_status in ('reversed','disputed') then coalesce(hidden_at,now()) else null end
    where attribution_id=a.id;
end $function$
;

-- Caller is an authenticated shop owner checked again against current membership.
-- Only the trusted server role can supply an owner identity.
create function public.shop_protections(p_owner uuid,p_page integer default 1,p_change jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Chicago')::date;
  purchase public.orders; attr public.referral_attributions; decision text; reason_note text;
  result jsonb; total integer; position_page integer;
begin
 if not exists(select 1 from public.shop_owners where auth_user_id=p_owner) then
   raise exception 'Owner access required.' using errcode='42501';
 end if;
 if p_change is not null then
   if p_change->>'action'='limit' then
     update notai_private.shop_limits set ai_limit=(p_change->>'cents')::int,changed_by=p_owner,changed_at=now()
       where singleton and ai_limit=(p_change->>'expected')::int;
     if not found then raise exception 'Refresh the daily limit.' using errcode='40001';end if;
   elsif p_change->>'action'='review' then
     decision:=p_change->>'decision';reason_note:=btrim(p_change->>'note');
     if decision is null or decision not in ('approved','declined') or coalesce(length(reason_note),0) not between 1 and 300 then
       raise exception 'Check the review details.' using errcode='22023';end if;
     select o.* into purchase from public.orders o join public.referral_attributions a on a.order_id=o.id
       where a.id=(p_change->>'id')::uuid for update of o;
     select * into attr from public.referral_attributions where id=(p_change->>'id')::uuid for update;
     if purchase.id is null or attr.status<>'awaiting_shipment' or attr.qualified_at is not null
       or purchase.fulfillment_status not in ('shipped','delivered') or purchase.payment_status<>'paid' or purchase.refunded_minor>0
       or notai_private.dispute_hold(purchase.id) or exists(select 1 from public.order_disputes where order_id=purchase.id and status='lost')
       then raise exception 'Eligibility changed.' using errcode='40001';end if;
     update notai_private.referral_reviews set state=decision,decided_at=now(),decided_by=p_owner,note=reason_note
        where attribution_id=attr.id and state='pending';
     if not found then raise exception 'Review already resolved.' using errcode='40001';end if;
     perform notai_private.settle_referral(purchase.id);
   else raise exception 'Unsupported change.' using errcode='22023';end if;
 end if;
 select count(*) into total from notai_private.referral_reviews r
   join public.referral_attributions a on a.id=r.attribution_id join public.orders o on o.id=a.order_id
   where r.state='pending' and a.status='awaiting_shipment' and o.fulfillment_status in ('shipped','delivered') and o.payment_status='paid';
 position_page:=greatest(1,least(p_page,(total+24)/25));
 select jsonb_build_object(
   'ai_limit',l.ai_limit,'wording_cost',l.wording_cost,'image_cost',l.image_cost,
   'ai_spend',coalesce(u.ai_spend,0),'codes',coalesce(u.codes,0),'step_up',coalesce(u.step_up,0),
   'blocked',coalesce(u.blocked,0),'mail_alert',coalesce(u.codes>=100,false),
   'count',total,'page',position_page,'items',coalesce((select jsonb_agg(item) from (
     select a.id,o.order_number,a.reward_minor as amount,a.currency,r.reason
      from notai_private.referral_reviews r join public.referral_attributions a on a.id=r.attribution_id
      join public.orders o on o.id=a.order_id
      where r.state='pending' and a.status='awaiting_shipment' and o.fulfillment_status in ('shipped','delivered') and o.payment_status='paid'
      order by r.created_at,r.attribution_id limit 25 offset (position_page-1)*25
   ) item),'[]'::jsonb))
 into result from notai_private.shop_limits l left join notai_private.shop_usage u on u.day=today where l.singleton;
 return result;
end $$;
revoke all on function public.shop_protections(uuid,integer,jsonb) from public,anon,authenticated;
grant execute on function public.shop_protections(uuid,integer,jsonb) to service_role;
