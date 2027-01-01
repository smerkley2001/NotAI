-- The ledger (including reversals) and review history are append-only. Read
-- their versions in the same snapshot as the amounts shown to the reviewer.
create function notai_private.finance_review_version(p_order uuid,p_refunded bigint)
returns text language sql stable set search_path='' as $$
  select p_refunded::text||':'||
    (select count(*) from notai_private.finance_entries where order_id=p_order)::text||':'||
    (select coalesce(max(id),0) from notai_private.finance_review_events where order_id=p_order)::text;
$$;
revoke all on function notai_private.finance_review_version(uuid,bigint) from public,anon,authenticated;

create or replace view notai_private.finance_order_metrics as
with costs as(select order_id,
 coalesce(sum(amount_minor) filter(where basis='actual' and category like 'cogs_%'),0)::bigint as cogs_actual,
 coalesce(sum(amount_minor) filter(where basis='estimate' and category like 'cogs_%'),0)::bigint as cogs_estimate,
 coalesce(sum(amount_minor) filter(where basis='actual' and category='payment_fee'),0)::bigint as fees_actual,
 coalesce(sum(amount_minor) filter(where basis='estimate' and category='payment_fee'),0)::bigint as fees_estimate
 from notai_private.finance_entries where order_id is not null group by order_id),raw as(
 select o.id,o.order_number,o.created_at,o.payment_status,o.fulfillment_status,o.currency,o.subtotal_minor,o.shipping_minor,o.discount_minor,o.credit_minor,o.tax_minor,o.total_minor,o.refunded_minor,
 (o.total_minor-o.tax_minor)::bigint as original_revenue,
 case when o.refunded_minor=0 then 0 when o.refunded_minor=o.total_minor then o.tax_minor when r.refund_total_minor=o.refunded_minor and r.refund_tax_minor is not null then r.refund_tax_minor else round(o.refunded_minor::numeric*o.tax_minor/nullif(o.total_minor,0))::bigint end as tax_refunded,
 (o.refunded_minor>0 and o.refunded_minor<o.total_minor and o.tax_minor>0 and (r.refund_total_minor is distinct from o.refunded_minor or r.refund_tax_minor is null)) as refund_estimated,
 coalesce(c.cogs_actual,0) as cogs_actual,coalesce(c.cogs_estimate,0) as cogs_estimate,coalesce(c.fees_actual,0) as fees_actual,coalesce(c.fees_estimate,0) as fees_estimate,
 coalesce(r.cogs_complete,false) as cogs_complete,coalesce(r.fees_complete,false) as fees_complete,r.refund_tax_minor as recorded_refund_tax_minor,r.refund_total_minor as recorded_refund_total_minor
 from public.orders o left join costs c on c.order_id=o.id left join notai_private.order_finance_reviews r on r.order_id=o.id
 where o.currency='USD' and o.payment_status in('paid','partially_refunded','refunded')),
 net as(select *, (refunded_minor-tax_refunded)::bigint as revenue_refunded,(original_revenue-refunded_minor+tax_refunded)::bigint as net_revenue from raw)
select *,case when cogs_complete then net_revenue-cogs_actual else null end as gross_profit,
 case when cogs_complete and fees_complete then net_revenue-cogs_actual-fees_actual else null end as contribution,
 case when cogs_complete and net_revenue>0 then round(100.0*(net_revenue-cogs_actual)/net_revenue,2) else null end as gross_margin_percent,
 notai_private.finance_review_version(id,refunded_minor) as review_version
from net;

-- Only the checked path may call the original writer. Take the same locks as
-- ledger corrections and refunds before comparing the submitted snapshot.
revoke execute on function public.finance_review(uuid,boolean,boolean,bigint),
  notai_private.finance_review(uuid,boolean,boolean,bigint) from authenticated,anon,public;
create function notai_private.finance_review(p_order uuid,p_cogs boolean,p_fees boolean,p_refund_tax bigint,p_version text)
returns void language plpgsql security definer set search_path='' as $$
declare refunded bigint;
begin
  if not exists(select from public.shop_owners where auth_user_id=auth.uid()) then
    raise exception 'Owner access required.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_order::text,10));
  select refunded_minor into refunded from public.orders where id=p_order and currency='USD'
    and payment_status in ('paid','partially_refunded','refunded') for update;
  if not found or p_version is null or p_version is distinct from notai_private.finance_review_version(p_order,refunded) then
    raise exception 'Costs, refunds or the review changed. Reload the order and check the new amounts before saving.' using errcode='40001';
  end if;
  perform notai_private.finance_review(p_order,p_cogs,p_fees,p_refund_tax);
end $$;
create function public.finance_review(p_order uuid,p_cogs boolean,p_fees boolean,p_refund_tax bigint,p_version text)
returns void language sql security invoker set search_path='' as $$
  select notai_private.finance_review(p_order,p_cogs,p_fees,p_refund_tax,p_version);
$$;
revoke all on function public.finance_review(uuid,boolean,boolean,bigint,text),
  notai_private.finance_review(uuid,boolean,boolean,bigint,text) from public,anon,authenticated;
grant execute on function public.finance_review(uuid,boolean,boolean,bigint,text),
  notai_private.finance_review(uuid,boolean,boolean,bigint,text) to authenticated;
