-- Shared 25-row pages, retaining legacy 20-row APIs during rollout and rollback.
begin;
CREATE OR REPLACE FUNCTION notai_private.finance_report_sized(p_from date, p_to date, p_offset integer, p_order uuid, p_page_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare actor uuid:=auth.uid();result jsonb;begin
 if actor is null or not exists(select 1 from public.shop_owners where auth_user_id=actor) then raise exception 'Owner access required.' using errcode='42501';end if;
 if p_page_size is null or p_page_size not in (20,25) then raise exception 'Invalid page size.';end if;
 if p_from is null or p_to is null or p_to<p_from or p_offset is null or p_offset<0 or p_offset>100000 then raise exception 'Check dates and page.';end if;
 if p_order is not null and not exists(select 1 from public.orders where id=p_order and currency='USD' and payment_status in('paid','partially_refunded','refunded')) then raise exception 'Paid USD order not found.';end if;
 with selected as(select * from notai_private.finance_order_metrics where (p_order is not null and id=p_order) or (p_order is null and created_at >= (p_from::timestamp at time zone 'America/Chicago') and created_at < ((p_to+1)::timestamp at time zone 'America/Chicago'))),summary as(
 select count(*) as order_count,coalesce(sum(original_revenue),0) as sales_before_refunds,coalesce(sum(revenue_refunded),0) as refunds_excluding_tax,coalesce(sum(net_revenue),0) as net_revenue,coalesce(sum(tax_minor-tax_refunded),0) as net_customer_tax,
 coalesce(sum(cogs_actual),0) as recorded_cogs,coalesce(sum(fees_actual),0) as recorded_fees,count(*) filter(where not cogs_complete) as missing_cogs,count(*) filter(where not fees_complete) as missing_fees,count(*) filter(where refund_estimated) as estimated_refunds,
 case when bool_and(cogs_complete) or count(*)=0 then coalesce(sum(gross_profit),0) else null end as gross_profit,
 case when bool_and(cogs_complete and fees_complete) or count(*)=0 then coalesce(sum(contribution),0) else null end as contribution,
 coalesce(sum(gross_profit) filter(where cogs_complete),0) as reviewed_gross_profit,count(*) filter(where cogs_complete) as reviewed_orders from selected),
 page as(select * from selected order by created_at desc,id desc limit p_page_size offset p_offset),
 expenses as(select coalesce(sum(amount_minor),0) as operating_expenses from notai_private.finance_entries where category like 'opex_%' and basis='actual' and occurred_on between p_from and p_to)
 select jsonb_build_object('currency','USD','summary',(select to_jsonb(s)||jsonb_build_object('gross_margin_percent',case when s.gross_profit is not null and s.net_revenue>0 then round(100.0*s.gross_profit/s.net_revenue,2) else null end,'operating_expenses',e.operating_expenses,'after_expenses',case when s.contribution is not null then s.contribution-e.operating_expenses else null end) from summary s cross join expenses e),'orders',coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc,id desc) from page),'[]'::jsonb),
 'entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_on desc,e.created_at desc,e.id desc) from(select f.*,exists(select 1 from notai_private.finance_entries r where r.reverses_id=f.id) as reversed from notai_private.finance_entries f where (p_order is not null and f.order_id=p_order) or (p_order is null and f.occurred_on between p_from and p_to) order by f.occurred_on desc,f.created_at desc,f.id desc limit p_page_size offset p_offset)e),'[]'::jsonb),
 'cost_sources',case when p_order is not null then (
   select jsonb_build_object(
     'cogs_actual', count(*) filter(where f.basis='actual' and f.category like 'cogs_%') > 0,
     'cogs_estimate', count(*) filter(where f.basis='estimate' and f.category like 'cogs_%') > 0,
     'fees_actual', count(*) filter(where f.basis='actual' and f.category='payment_fee') > 0,
     'fees_estimate', count(*) filter(where f.basis='estimate' and f.category='payment_fee') > 0,
     'printful',(select jsonb_build_object('quote_minor',s.quoted_minor,'status',s.provider_status,'id',s.provider_id)
                  from public.printful_submissions s where s.order_id=p_order))
   from notai_private.finance_entries f where f.order_id=p_order and f.reverses_id is null
     and not exists(select 1 from notai_private.finance_entries reversal where reversal.reverses_id=f.id)
 ) end,
 'entry_count',(select count(*) from notai_private.finance_entries f where (p_order is not null and f.order_id=p_order) or (p_order is null and f.occurred_on between p_from and p_to)),
 'credit_liability',(select coalesce(sum(greatest(balance,0)),0) from(select sum(amount_minor) as balance from public.credit_ledger where currency='USD' group by user_id)b),
 'reviews',case when p_order is not null then coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from(select actor_id,details,created_at from notai_private.finance_review_events where order_id=p_order order by created_at desc limit 10)r),'[]'::jsonb) else '[]'::jsonb end) into result;
 return result;
end $function$;

revoke all on function notai_private.finance_report_sized(date,date,integer,uuid,integer) from public,anon,authenticated;
grant execute on function notai_private.finance_report_sized(date,date,integer,uuid,integer) to authenticated;
create or replace function notai_private.finance_report(p_from date,p_to date,p_offset integer default 0,p_order uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select notai_private.finance_report_sized(p_from,p_to,p_offset,p_order,20);
$$;
create function public.finance_report_page(p_from date,p_to date,p_offset integer default 0,p_order uuid default null)
returns jsonb language sql security invoker set search_path='' as $$
 select notai_private.finance_report_sized(p_from,p_to,p_offset,p_order,25);
$$;
revoke all on function public.finance_report_page(date,date,integer,uuid) from public,anon,authenticated;
grant execute on function public.finance_report_page(date,date,integer,uuid) to authenticated;

create function notai_private.owner_directory_page(p_search text default '',p_page integer default 1,p_owners_only boolean default true) returns jsonb language plpgsql security definer set search_path='' as $$declare result jsonb;term text:=lower(btrim(coalesce(p_search,'')));begin
 if auth.uid() is null or not exists(select 1 from public.shop_owners where auth_user_id=auth.uid()) then raise exception 'Owner access required.' using errcode='42501';end if;
 if p_page is null or p_page<1 or p_page>100000000 then raise exception 'Invalid page.';end if;
 if length(term)>100 or (not p_owners_only and length(term)<2) or p_owners_only is null then raise exception 'Enter at least two characters to search users.';end if;
 term:=replace(replace(replace(term,'\','\\'),'%','\%'),'_','\_');
 with matches as (
 select u.id,u.email,coalesce(p.full_name,u.raw_user_meta_data->>'full_name','') as full_name,p.handle,(o.auth_user_id is not null) as is_owner,(u.email_confirmed_at is not null and u.is_anonymous=false and (u.banned_until is null or u.banned_until<now())) as eligible
 from auth.users u left join public.profiles p on p.auth_user_id=u.id left join public.shop_owners o on o.auth_user_id=u.id
 where (not p_owners_only or o.auth_user_id is not null) and (p_owners_only or (u.is_anonymous=false and (lower(u.email) like term||'%' or lower(p.full_name) like term||'%' or lower(p.handle) like term||'%')))
 ),counts as(select count(*) as total,greatest(1,ceil(count(*)/25.0)::integer) as pages from matches),paging as(select total,pages,least(p_page,pages) as page from counts),page as(select * from matches order by id limit 25 offset (select (page::bigint-1)*25 from paging))
 select jsonb_build_object('users',coalesce((select jsonb_agg(to_jsonb(page) order by id) from page),'[]'::jsonb),'pagination',(select to_jsonb(paging)||jsonb_build_object('page_size',25) from paging),'owner_count',(select count(*) from public.shop_owners),'self_id',auth.uid(),'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from(select a.id,a.action,a.created_at,coalesce(actor.email,a.actor_id::text) as actor,coalesce(target.email,a.target_id::text) as target from notai_private.owner_access_events a left join auth.users actor on actor.id=a.actor_id left join auth.users target on target.id=a.target_id order by a.created_at desc,a.id desc limit 20)e),'[]'::jsonb)) into result;
 return result;
end $$;

revoke all on function notai_private.owner_directory_page(text,integer,boolean) from public,anon,authenticated;
grant execute on function notai_private.owner_directory_page(text,integer,boolean) to authenticated;
create function public.owner_directory_page(p_search text default '',p_page integer default 1,p_owners_only boolean default true)
returns jsonb language sql security invoker set search_path='' as $$
 select notai_private.owner_directory_page(p_search,p_page,p_owners_only);
$$;
revoke all on function public.owner_directory_page(text,integer,boolean) from public,anon,authenticated;
grant execute on function public.owner_directory_page(text,integer,boolean) to authenticated;
commit;
