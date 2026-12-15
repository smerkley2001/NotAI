import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('owner-only campaign, cost, referral and abandonment reporting',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`
 create schema auth;
 create schema notai_private;
 create role anon;create role authenticated;create role service_role;
 grant usage on schema notai_private to authenticated;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.actor',true),'')::uuid $$;
 create table shop_owners(auth_user_id uuid);
 create table growth_events(session_id int,event text,device text,source text,occurred_at timestamptz,primary key(session_id,event));
 create table growth_order_sessions(order_id int primary key,session_id int);
 create table orders(id int primary key,user_id int);
 create table notai_private.finance_order_metrics(id int primary key,created_at timestamptz,net_revenue bigint,credit_minor bigint,contribution bigint,refund_estimated boolean);
 create table order_items(order_id int,product_snapshot jsonb,variant_id int,quantity int);
 create table product_variants(id int primary key,provider_product_id bigint);
 create table referral_attributions(id int primary key,order_id int,status text,reward_minor bigint,currency text);
 create table credit_ledger(attribution_id int,amount_minor bigint,kind text,currency text);
 create table notai_private.finance_entries(id int primary key,reverses_id int,reference text,amount_minor bigint,occurred_on date,category text,currency text,basis text);
 insert into shop_owners values('11111111-1111-4111-8111-111111111111');
 insert into orders values(1,100),(2,100),(3,101),(4,102);
 insert into notai_private.finance_order_metrics values
  (1,'2026-12-02 08:00Z',2300,0,800,false),(2,'2026-12-02 09:00Z',2000,300,500,false),
  (3,'2026-12-02 10:00Z',2500,0,1050,false),(4,'2026-12-03 06:00Z',2200,0,null,false);
 insert into order_items values(1,'{"provider_product_id":71}',1,2),(1,'{}',1,1),(2,'{}',1,2),(3,'{}',2,1);
 insert into product_variants values(1,71),(2,438);
 insert into referral_attributions values(1,1,'qualified',300,'USD'),(2,3,'awaiting_shipment',300,'USD');
 insert into credit_ledger values (1,300,'earn','USD'),(1,-300,'reversal','USD'),(1,300,'adjustment','USD');
 insert into growth_order_sessions values(1,1),(2,1),(99,2);
 insert into notai_private.finance_entries values
  (1,null,'[campaign:soccer] invoice',800,'2026-12-02','opex_marketing','USD','actual'),
  (2,1,'reversal',-800,'2026-12-02','opex_marketing','USD','actual'),
  (3,null,'[campaign:soccer] final',700,'2026-12-02','opex_marketing','USD','actual'),
  (4,null,'untagged',100,'2026-12-02','opex_marketing','USD','actual'),
  (5,null,'[campaign:teachers]',300,'2026-12-02','opex_marketing','USD','estimate');
 `);
 await db.exec(await readFile(new URL('../supabase/migrations/20261215171905_shopping_performance.sql',import.meta.url),'utf8'));
 await db.exec(`
 insert into growth_events values
   (1,'visit','mobile','paid','2026-12-02 06:00Z','soccer',null),
   (1,'idea_used','mobile','paid','2026-12-02 06:01Z',null,'soccer-1'),
   (2,'visit','desktop','paid','2026-12-02 14:00Z','soccer',null),
   (3,'visit','mobile','qr','2026-12-02 05:59Z',null,null),
   (4,'visit','mobile','direct','2026-12-02 18:00Z',null,null),
   (4,'personalized','mobile','direct','2026-12-02 18:01Z',null,null);
 alter table growth_events add column first_session_id int;`);
 const migration=await readFile(new URL('../supabase/migrations/20261215232000_order_continuity.sql',import.meta.url),'utf8');
 const performance=migration.match(/CREATE OR REPLACE FUNCTION notai_private\.shopping_performance[\s\S]+?\$function\$;/);
 assert.ok(performance);
 await db.exec(performance[0]);
 await db.exec('set role anon');
 const query=async(device=null,until='2026-12-02')=>(await db.query("select public.shopping_performance('2026-12-02',$1,$2,null) r",[until,device])).rows[0].r;
 await assert.rejects(query(),/permission denied/i);
 await db.exec("set role authenticated;set test.actor='11111111-1111-4111-8111-111111111112'");
 await assert.rejects(query(),/Owner access required/);
 await db.exec("set test.actor='11111111-1111-4111-8111-111111111111'");
 await assert.rejects(query(null,'2027-03-02'),/Invalid reporting/);
 const r=await query();
 assert.equal(r.shop.orders,3);assert.equal(r.shop.revenue,6800);assert.equal(r.shop.contribution,2350);
 assert.equal(r.shop.first_order_limit,625);assert.equal(r.shop.redeemed,300);
 assert.equal(r.shop.issued,300);assert.equal(r.shop.pending,300);assert.equal(r.shop.qr_orders,2);
 assert.equal(r.styles[0].shirts,5);assert.equal(r.styles[0].orders,2);
 assert.equal(r.marketing,800);assert.equal(r.untagged,100);
 assert.deepEqual(r.campaigns,[{campaign:'soccer',visits:2,orders:2,new_customers:1,revenue:4300,contribution:1300,spend:700}]);
 assert.deepEqual(r.stops,{payment:1,paid:1,personalized:1});
 assert.deepEqual(r.ideas,[{idea_key:'soccer-1',visits:1,orders:2,revenue:4300}]);
 const segment=await query('mobile');assert.equal(segment.campaigns[0].spend,null);assert.equal(segment.campaigns[0].visits,1);
 assert.equal(segment.shop.orders,3);
 const incomplete=await query(null,'2026-12-03');
 assert.equal(incomplete.shop.contribution,null);assert.equal(incomplete.shop.first_order_limit,null);
 await db.exec('reset role;update notai_private.finance_order_metrics set refund_estimated=true where id=1');
 assert.equal((await query()).shop.first_order_limit,null);
});
