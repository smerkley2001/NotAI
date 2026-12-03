import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {pageInfo,resultSummary,pageNumber} from '../src/owner-list-state.js';

test('owner pages clamp safely and describe exact ranges',()=>{
 assert.equal(pageNumber('1.5'),1);assert.equal(pageNumber('-2'),1);
 assert.deepEqual(pageInfo(69,99),{page:3,pages:3,page_size:25,total:69});
 assert.equal(resultSummary(pageInfo(69,3),'variants'),'Showing 51–69 of 69 variants.');
 assert.equal(resultSummary(pageInfo(0),'orders'),'No orders match these filters.');
});
test('paged owner directory and finance reads preserve security, exact counts and legacy pages',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon;create role authenticated;
 create schema auth;create schema notai_private;
 create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',email_confirmed_at timestamptz,is_anonymous boolean default false,banned_until timestamptz);
 create table public.profiles(auth_user_id uuid,full_name text,handle text);
 create table public.shop_owners(auth_user_id uuid);
 create table notai_private.owner_access_events(id int,actor_id uuid,target_id uuid,action text,created_at timestamptz);
 create table public.orders(id uuid,currency text,payment_status text);
 create table notai_private.finance_order_metrics(id uuid,created_at timestamptz,original_revenue bigint,revenue_refunded bigint,net_revenue bigint,tax_minor bigint,tax_refunded bigint,cogs_actual bigint,fees_actual bigint,cogs_complete boolean,fees_complete boolean,refund_estimated boolean,gross_profit bigint,contribution bigint);
 create table notai_private.finance_entries(id uuid,order_id uuid,category text,basis text,amount_minor bigint,occurred_on date,created_at timestamptz,reverses_id uuid);
 create table public.printful_submissions(order_id uuid,quoted_minor bigint,provider_status text,provider_id bigint);
 create table public.credit_ledger(user_id uuid,currency text,amount_minor bigint);
 create table notai_private.finance_review_events(order_id uuid,actor_id uuid,details jsonb,created_at timestamptz);
 insert into auth.users(id,email,email_confirmed_at) select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'customer'||n||'@example.invalid',now() from generate_series(1,61)n;
 insert into public.shop_owners select id from auth.users where email='customer1@example.invalid';
 insert into notai_private.finance_order_metrics select id,'2026-12-01T12:00:00Z',100,0,100,0,0,20,5,true,true,false,80,75 from auth.users;
 insert into notai_private.finance_entries select id,null,'opex_software','actual',10,'2026-12-01','2026-12-01',null from auth.users;
 `);
 await db.exec(await readFile('supabase/migrations/20261203131949_owner_list_pagination.sql','utf8'));
 await db.exec("create function public.finance_report(p_from date,p_to date,p_offset integer default 0,p_order uuid default null) returns jsonb language sql as $$select notai_private.finance_report(p_from,p_to,p_offset,p_order);$$;");
 const q=async sql=>(await db.query(sql)).rows[0].result;
 await assert.rejects(q("select public.owner_directory_page() as result"),/Owner access required/);
 await assert.rejects(q("select public.finance_report_page('2026-12-01','2026-12-03') as result"),/Owner access required/);
 await db.exec("set test.uid='00000000-0000-4000-8000-000000000001'");
 const first=await q("select public.owner_directory_page('customer',1,false) as result");
 const next=await q("select public.owner_directory_page('customer',2,false) as result");
 const last=await q("select public.owner_directory_page('customer',999,false) as result");
 assert.equal(first.users.length,25);assert.equal(next.users.length,25);assert.equal(last.users.length,11);
 assert.equal(last.pagination.page,3);assert.equal(first.pagination.total,61);
 assert.equal(new Set([...first.users,...next.users,...last.users].map(u=>u.id)).size,61);
 assert.equal((await q("select public.owner_directory_page('%',1,true) as result")).users.length,1);
 assert.equal((await q("select public.owner_directory_page('customer%',1,false) as result")).pagination.total,0);
 await assert.rejects(q("select public.owner_directory_page('c',1,false) as result"),/at least two/);
 const report=await q("select public.finance_report_page('2026-12-01','2026-12-03') as result");
 const legacy=await q("select public.finance_report('2026-12-01','2026-12-03') as result");
 assert.deepEqual(report.summary,legacy.summary);assert.equal(report.summary.order_count,61);
 assert.equal(report.orders.length,25);assert.equal(report.entries.length,25);
 assert.equal(legacy.orders.length,20);assert.equal(legacy.entries.length,20);
 const final=await q("select public.finance_report_page('2026-12-01','2026-12-03',50) as result");
 assert.equal(final.orders.length,11);assert.equal(final.entries.length,11);
 assert.equal(final.entries[0].id,report.entries[0].id.replace('061','011'));
 await db.exec("set test.uid='00000000-0000-4000-8000-000000000002'");
 await assert.rejects(q("select public.owner_directory_page() as result"),/Owner access required/);
 await assert.rejects(q("select public.finance_report_page('2026-12-01','2026-12-03') as result"),/Owner access required/);
 const grants=await db.query("select has_function_privilege('anon','public.owner_directory_page(text,integer,boolean)','execute') as access,has_function_privilege('anon','public.finance_report_page(date,date,integer,uuid)','execute') as finance");
 assert.deepEqual(grants.rows[0],{access:false,finance:false});
 }finally{await db.close();}
});
