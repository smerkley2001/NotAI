import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {PNG} from 'pngjs';
import {eventValues,measuredValues,scanDigest,growthEnabled} from '../lib/growth-measurement.js';
import {cleanShowcase,photoReceipt,reviewedPhoto} from '../lib/growth-showcase.js';
import {customerMessage,customerEmailEnabled,dispatchCustomerEmails} from '../lib/customer-email.js';

test('measurements are allowlisted and scan digests cannot be reused across days or shirts',()=>{
 const id=randomUUID(),x=eventValues({session_id:id,event:'reviewed',device:'mobile',source:'qr',style:12,color:'navy',size:'XL',occasion:true,email:'never-store@example.invalid',line1:'private design',token:'secret'});
 assert.deepEqual(x,{session_id:id,event:'reviewed',device:'mobile',source:'qr',style:12,color:'navy',size:'XL',occasion:true});
 assert.throws(()=>eventValues({...x,session_id:'bad'}));
 assert.throws(()=>eventValues({...x,event:'payment_confirmed'}));
 assert.equal(scanDigest('secret','shirt','2026-12-01',id),scanDigest('secret','shirt','2026-12-01',id));
 assert.notEqual(scanDigest('secret','shirt','2026-12-01',id),scanDigest('secret','shirt','2026-12-02',id));
 assert.notEqual(scanDigest('secret','shirt','2026-12-01',id),scanDigest('secret','other','2026-12-01',id));
 assert.equal(growthEnabled({}),false);
});
test('only a validated ad visit can carry a different opted-in origin',async()=>{
 const first_session_id=randomUUID(),event={session_id:randomUUID(),first_session_id,event:'visit',campaign:'teachers.ad2',source:'paid',device:'desktop'};
 assert.equal((await measuredValues(event)).first_session_id,first_session_id);
 for(const change of [{event:'reviewed'},{campaign:'Private text'},{source:'direct'},{first_session_id:'unknown'},{first_session_id:event.session_id}]){
   assert.equal((await measuredValues({...event,...change})).first_session_id,undefined);
 }
});
test('customer photos require consent and are decoded, bounded and re-encoded',()=>{
 const data=(w,h)=>{const image=new PNG({width:w,height:h});image.data.fill(255);return 'data:image/png;base64,'+PNG.sync.write(image).toString('base64');};
 const body={order_id:randomUUID(),consent:true,story:' A real story. ',display_name:' Human ',photo:data(160,180)};
 const clean=cleanShowcase(body);
 assert.equal(clean.story,'A real story.');assert.equal(clean.display_name,'Human');
 const image=PNG.sync.read(Buffer.from(clean.photo_png,'base64'));assert.equal(image.width,160);assert.equal(image.height,180);
 for(const bad of [{consent:false},{photo:data(159,180)},{photo:'data:image/png;base64,AAAA'},{story:''},{order_id:'not-uuid'}])assert.throws(()=>cleanShowcase({...body,...bad}));
});
test('customer mail uses order-specific links, excludes another buyer from credit mail, and requires optional-mail prerequisites',async()=>{
 const c={eligible:true,kind:'payment_confirmed',email:'customer@example.invalid',order_id:randomUUID(),order_number:837,amount_minor:2499,currency:'USD',quantity:1,unsubscribe_token:randomUUID()};
 const mail=customerMessage(c);
 assert.equal(mail.reply_to,undefined);assert.doesNotMatch(mail.text,/reply to/i);
 assert.match(mail.text,/Order #837/);assert.ok(mail.text.includes(c.order_id));assert.match(mail.text,/\$24\.99 paid/);
 const credit=customerMessage({...c,kind:'credit_earned',amount_minor:300});
 assert.match(credit.text,/\$3\.00/);assert.ok(!credit.text.includes(c.order_id));assert.ok(!credit.text.includes('837'));
 assert.throws(()=>customerMessage({...c,kind:'checkout_reminder'}));
 const optional=customerMessage({...c,kind:'story_invite'},'Test postal address <example>');
 assert.match(optional.text,/Unsubscribe:/);assert.ok(optional.text.includes(c.unsubscribe_token));assert.match(optional.html,/&lt;example&gt;/);
 assert.equal(customerEmailEnabled({VERCEL_ENV:'preview',NOTAI_CUSTOMER_EMAIL_ENABLED:'true',RESEND_API_KEY:'test',NOTAI_SUPPORT_EMAIL:'support@example.invalid'}),false);
 let called=false;assert.equal((await dispatchCustomerEmails(null,null,{env:{},send:()=>{called=true;}})).state,'disabled');assert.equal(called,false);
});
test('additive growth SQL isolates data, deduplicates milestones, respects privacy, withdraws photos, and rechecks email eligibility',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema notai_private;
 create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,email_confirmed_at timestamptz,banned_until timestamptz);
 create table public.profiles(id uuid primary key,auth_user_id uuid references auth.users,archived_at timestamptz,network_visibility text);
 create table public.orders(id uuid primary key,user_id uuid references profiles,payment_status text,fulfillment_status text,stripe_session_id text,stripe_payment_intent text,contact_email text,order_number bigint,currency text,total_minor bigint,created_at timestamptz default now());
 create table public.shirts(id uuid primary key,user_id uuid,wearer_id uuid,qr_state text);
 create table public.order_items(order_id uuid,quantity integer);
 create table public.credit_ledger(id uuid primary key,user_id uuid,currency text,amount_minor bigint,kind text,order_id uuid,reverses_entry_id uuid,attribution_id uuid);
 create table public.referral_attributions(id uuid primary key,order_id uuid,status text,referrer_id uuid,currency text,reward_minor integer,attributed_at timestamptz default now());
 create table notai_private.referral_reviews(attribution_id uuid,state text);
 create function notai_private.current_profile() returns uuid language sql as $profile$ select id from public.profiles where auth_user_id is not null limit 1 $profile$;
 create table public.shop_owners(auth_user_id uuid primary key);
 create table public.shipments(id uuid primary key,order_id uuid,user_id uuid,provider_shipment_id text,tracking_number text,shipped_at timestamptz,delivered_at timestamptz,returned_at timestamptz,return_reason text);
 create table public.shipment_shirts(shipment_id uuid,shirt_id uuid);
 create table public.order_cancellations(order_id uuid);
 create table public.order_events(order_id uuid,actor_id uuid,event_type text,details jsonb);
 create table public.order_disputes(order_id uuid);
 create function notai_private.dispute_hold(uuid) returns boolean language sql as $hold$ select exists(select from public.order_disputes where order_id=$1) $hold$;
 alter table public.order_items add column id uuid default gen_random_uuid();
 alter table public.shirts add column order_item_id uuid;
 alter table public.orders add column updated_at timestamptz,add column checkout_generation integer default 0,add column checkout_reopened_at timestamptz, add column gift_invitation_id uuid;
 create table public.gift_invitations(id uuid,status text);
 create table public.payment_events(order_id uuid,event_type text);
 create table notai_private.network_people(profile_id uuid primary key,parent_id uuid);
 `);
 for(const file of ['20261215132220_growth_measurement_and_showcase.sql','20261215132227_customer_email_lifecycle.sql'])await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
 await db.exec(await readFile('supabase/migrations/20261202020616_checkout_reservation_recovery.sql','utf8'));
 await db.exec(await readFile('supabase/migrations/20261215232000_order_continuity.sql','utf8'));
 const q=async(sql,params=[]) => (await db.query(sql,params)).rows;
 const one=async(sql,params=[]) => (await q(sql,params))[0];
 const [u,p,child,grand,great,order,shirt,session,story,entry]=Array.from({length:10},randomUUID);
 await q("insert into auth.users(id,email,email_confirmed_at) values($1,'customer@example.invalid',now())",[u]);
 await q("insert into profiles values($1,$2,null,'public'),($3,null,null,'private'),($4,null,null,'public'),($5,null,null,'public')",[p,u,child,grand,great]);
 await q("insert into notai_private.network_people values($1,$2),($3,$1),($4,$3)",[child,p,grand,great]);
 await q("insert into orders(id,user_id,payment_status,fulfillment_status,contact_email,order_number,currency,total_minor) values($1,$2,'pending','unfulfilled','customer@example.invalid',123,'USD',2499)",[order,p]);
 await q("insert into order_items values($1,1)",[order]);
 await q("insert into shirts values($1,$2,null,'active')",[shirt,p]);
 await q("insert into growth_events(session_id,event,device,source) values($1,'visit','mobile','qr')",[session]);
 await q("insert into growth_events(session_id,event,device,source) values($1,'visit','mobile','qr') on conflict do nothing",[session]);
 await q("insert into growth_events(session_id,event,device,source,style,color,size) values($1,'reviewed','mobile','qr',12,'navy','XL')",[session]);
 await q("insert into growth_order_sessions(order_id,session_id) values($1,$2)",[order,session]);
 const report=async()=> (await one("select growth_report((now() at time zone 'America/Chicago')::date,(now() at time zone 'America/Chicago')::date,'mobile','qr') as r")).r;
 let r=await report();assert.equal(r.sessions,1);assert.equal(r.opened,1);assert.equal(r.purchased,0);assert.equal(r.styles['12'],1);
 await q("update orders set stripe_session_id='test-session' where id=$1",[order]);
 assert.equal((await q("select kind from customer_email_jobs")).length,0);
 await q("insert into customer_email_preferences(profile_id,checkout_reminders,story_invitations) values($1,true,true)",[p]);
 await q("update orders set stripe_session_id='test-session-2' where id=$1",[order]);
 await q("update orders set payment_status='paid' where id=$1",[order]);
 await q("update orders set payment_status='paid' where id=$1",[order]);
 r=await report();assert.equal(r.purchased,1);assert.equal(r.confirmed_orders,1);
 await q("update orders set fulfillment_status='in_production' where id=$1",[order]);
 const pkg=randomUUID(),other=randomUUID(),shirt2=randomUUID();
 await q("insert into shop_owners values($1)",[u]);
 await q("update order_items set quantity=2");
 await q("insert into shirts values($1,$2,null,'active')",[shirt2,p]);
 await q('update shirts set order_item_id=(select id from order_items)');
 await q("insert into shipments values($1,$2,$3,'printful:8:10','first',now()-interval '1 day'),($4,$2,$3,'printful:8:11','second',now()-interval '1 day')",[pkg,order,p,other]);
 await q('insert into shipment_shirts values($1,$2),($3,$4)',[pkg,shirt,other,shirt2]);
 await q("update orders set fulfillment_status='shipped' where id=$1",[order]);
 const confirm=async(owner=u,tracking='second')=>(await one('select confirm_package_delivery($1,$2,null,null,$3,$4) result',[order,other,owner,tracking])).result;
 await assert.rejects(confirm(randomUUID()),/Owner required/);
 assert.equal(await confirm(u,'changed'),'blocked');
 const scan=async()=>(await one("select confirm_package_delivery($1,null,'printful:8:10',now()-interval '1 hour',null,'first') result",[order])).result;
 assert.equal(await scan(),'package_confirmed');assert.equal(await scan(),'package_confirmed');
 assert.equal((await one('select fulfillment_status from orders')).fulfillment_status,'shipped');
 assert.equal((await q("select * from customer_email_jobs where kind='delivered'")).length,0);
 await q('insert into order_disputes values($1)',[order]);
 assert.equal(await confirm(),'blocked');
 await q('delete from order_disputes');
 assert.equal(await confirm(),'delivered');assert.equal(await confirm(),'delivered');
 assert.equal((await q("select * from order_events where event_type='package_delivered'")).length,2);
 for(const role of ['anon','authenticated'])assert.equal((await one("select has_function_privilege($1,'public.confirm_package_delivery(uuid,uuid,text,timestamptz,uuid,text)','EXECUTE') allowed",[role])).allowed,false);
 await q("insert into credit_ledger values($1,$2,'USD',300,'earn',$3,null)",[entry,p,order]);
 await q("insert into growth_scan_days(shirt_id,wearer_id,session_digest) values($1,$2,$3)",[shirt,p,'a'.repeat(64)]);
 await q("insert into growth_scan_days(shirt_id,wearer_id,session_digest) values($1,$2,$3) on conflict do nothing",[shirt,p,'a'.repeat(64)]);
 let impact=(await one("select growth_impact($1) as r",[p])).r;
 assert.equal(impact.direct,1);assert.equal(impact.connections,1);assert.equal(impact.scans_90d,1);assert.equal(impact.credits[0].earned,300);
 await q("update profiles set network_visibility='public' where id=$1",[child]);
 impact=(await one("select growth_impact($1) as r",[p])).r;assert.equal(impact.connections,3);
 await q("update shirts set wearer_id=$1 where id=$2",[child,shirt]);
 assert.equal((await one("select growth_impact($1) as r",[p])).r.scans_90d,0);
 await q("insert into customer_showcase(id,order_id,profile_id,story,photo_png,consent_at) values($1,$2,$3,'Sample','test-bytes',now())",[story,order,p]);
 assert.equal((await one("select growth_showcase_photo($1) as photo",[story])).photo,null);
 await q("update customer_showcase set state='published' where id=$1",[story]);
 assert.equal((await one("select growth_showcase_photo($1) as photo",[story])).photo,'test-bytes');
 await q("update customer_showcase set state='withdrawn',photo_png=null,story='',consent_at=null where id=$1",[story]);
 assert.equal((await one("select growth_showcase_photo($1) as photo",[story])).photo,null);
 assert.equal((await q("select * from growth_public_showcase")).length,0);
 const kinds=(await q("select kind from customer_email_jobs order by kind")).map(x=>x.kind);
 assert.deepEqual(kinds,['checkout_reminder','credit_earned','delivered','payment_confirmed','production_started','story_invite']);
 await q("update customer_email_jobs set next_attempt=now()-interval '1 minute'");
 const claims=await q("select * from claim_customer_email_jobs(null,12)");
 assert.equal(claims.length,6);assert.equal((await q("select * from claim_customer_email_jobs(null,12)")).length,0);
 const context={};for(const j of claims){const x=(await one("select customer_email_context($1,$2) as r",[j.id,j.lease])).r;context[x.kind]=x;}
 assert.equal(context.payment_confirmed.eligible,true);assert.equal(context.checkout_reminder.eligible,false);assert.equal(context.production_started.eligible,false);assert.equal(context.delivered.eligible,true);assert.equal(context.credit_earned.order_id,null);
 const referral=randomUUID();
 await q("insert into referral_attributions(id,order_id,status,referrer_id,currency,reward_minor) values($1,$2,'qualified',$3,'USD',300)",[referral,order,p]);
 await q('update credit_ledger set attribution_id=$1 where id=$2',[referral,entry]);
 const creditAllowed=async()=>(await one("select customer_email_context(id,lease) ctx from customer_email_jobs where kind='credit_earned'")).ctx.eligible;
 const earned=async()=>(await one("select growth_impact($1) as r",[p])).r.credits[0].earned;
 assert.equal(await creditAllowed(),true);
 await q("insert into credit_ledger values($1,$2,'USD',-300,'reversal',$3,null,$4)",[randomUUID(),p,order,referral]);
 assert.equal(await earned(),0);assert.equal(await creditAllowed(),false);
 await q("update referral_attributions set status='disputed'");
 await q("insert into credit_ledger values($1,$2,'USD',300,'adjustment',$3,null,$4)",[randomUUID(),p,order,referral]);
 await q("insert into credit_ledger values($1,$2,'USD',125,'adjustment',null,null,null)",[randomUUID(),p]);
 assert.equal(await creditAllowed(),false);
 await q("update referral_attributions set status='qualified'");
 assert.equal(await creditAllowed(),true);assert.equal(await earned(),300);
 assert.equal((await q("select id from customer_email_jobs where kind='credit_earned'")).length,1);
 await q("update referral_attributions set status='awaiting_shipment'");
 await q("insert into notai_private.referral_reviews values($1,'pending')",[referral]);
 const [review]=(await one('select notai_private.my_referrals() info')).info;
 assert.equal(review.status,'under_review');assert.equal(review.order_id,undefined);
 await q("update customer_email_preferences set story_invitations=false where profile_id=$1",[p]);
 const storyJob=await one("select id,lease from customer_email_jobs where kind='story_invite'");
 assert.equal((await one("select customer_email_context($1,$2) as r",[storyJob.id,storyJob.lease])).r.eligible,false);
 await q("select mark_printful_return($1,'printful:8:10',now(),'test')",[order]);
 assert.equal(await scan(),'blocked');assert.equal(await confirm(),'package_confirmed');
 assert.equal((await one('select fulfillment_status from orders')).fulfillment_status,'shipped');
 assert.equal((await one("select customer_email_context(id,lease) ctx from customer_email_jobs where kind='delivered'")).ctx.eligible,false);
 await q("update customer_email_jobs set state='pending',lease=null,lease_until=null,first_attempt=now()-interval '24 hours' where kind='payment_confirmed'");
 await q("select * from claim_customer_email_jobs(null,12)");
 assert.equal((await one("select state from customer_email_jobs where kind='payment_confirmed'")).state,'review');
 const stuck=randomUUID(),gift=randomUUID();
 await q("insert into orders(id,user_id,payment_status,fulfillment_status,gift_invitation_id,created_at) values($1,$2,'pending','unfulfilled',$3,now()-interval '3 days')",[stuck,p,gift]);
 await q("insert into gift_invitations values($1,'buying')",[gift]);
 await q('update orders set checkout_session_requested=true where id=$1',[stuck]);
 const release=async(who=u,version=0)=>(await one("select release_missing_checkout(id,$2,checkout_requested_at,$3) ok from orders where id=$1",[stuck,version,who])).ok;
 assert.equal(await release(),false);
 await q("update orders set checkout_requested_at=now()-interval '26 hours' where id=$1",[stuck]);
 await assert.rejects(release(randomUUID()),/Owner required/);
 assert.equal(await release(u,1),false);
 await q("update orders set checkout_lease_until=now()+interval '1 minute' where id=$1",[stuck]);
 assert.equal(await release(),false);
 await q("update orders set checkout_lease_until=null,stripe_payment_intent='processing' where id=$1",[stuck]);
 assert.equal(await release(),false);
 await q("update orders set stripe_payment_intent=null where id=$1",[stuck]);
 await q("insert into payment_events values($1,'paid')",[stuck]);assert.equal(await release(),false);
 await q("delete from payment_events where order_id=$1",[stuck]);
 assert.equal(await release(),true);assert.equal(await release(),false);
 assert.equal((await one('select status from gift_invitations where id=$1',[gift])).status,'submitted');
 assert.equal((await one('select payment_status from orders where id=$1',[stuck])).payment_status,'failed');
 assert.equal((await q('select * from order_events where order_id=$1',[stuck])).length,1);
 for(const role of ['anon','authenticated']){
  assert.equal((await one("select has_function_privilege($1,'public.release_missing_checkout(uuid,integer,timestamptz,uuid)','EXECUTE') allowed",[role])).allowed,false);
  for(const table of ['growth_events','growth_order_sessions','growth_scan_days','customer_showcase','customer_email_preferences','customer_email_jobs','growth_public_showcase'])assert.equal((await one("select has_table_privilege($1,$2,'SELECT') as allowed",[role,'public.'+table])).allowed,false);
  assert.equal((await one("select has_function_privilege($1,'public.growth_impact(uuid)','EXECUTE') as allowed",[role])).allowed,false);
 }
 }finally{await db.close();}
});

test('reviewing a photo is specific to its owner, story and submitted version',()=>{
 const owner=randomUUID(),story={id:randomUUID(),version:3},key=randomUUID();
 const receipt=photoReceipt(owner,story,key);
 assert.equal(reviewedPhoto(owner,story,receipt,key),true);
 for(const other of [null,undefined,'',receipt.slice(1),'0'.repeat(64)]){
  assert.equal(reviewedPhoto(owner,story,other,key),false);
 }
 assert.equal(reviewedPhoto(randomUUID(),story,receipt,key),false);
 assert.equal(reviewedPhoto(owner,{...story,id:randomUUID()},receipt,key),false);
 assert.equal(reviewedPhoto(owner,{...story,version:4},receipt,key),false);
});

test('email batch totals distinguish delivery, cancellations, retries and jobs needing review',async()=>{
 const recipient='test@example.invalid';
 const env={VERCEL_ENV:'production',NOTAI_CUSTOMER_EMAIL_ENABLED:'true',RESEND_API_KEY:'test',NOTAI_SUPPORT_EMAIL:recipient};
 const ids=['sent','failed','withdrawn','review','expired'];
 const jobs=ids.map(id=>({id,lease:randomUUID(),first_attempt:id==='withdrawn'?null:'prior',message:{to:[recipient]}}));
 const finished={};
 const store={
   rpc(name,args){
     const data=name==='claim_customer_email_jobs'?jobs:{eligible:!['withdrawn','review'].includes(args.p_job),email:recipient,kind:'payment_confirmed'};
     return {abortSignal:async()=>({data})};
   },
   from(){
     return {update(changes){
       let id;
       return {
         eq(k,v){if(k==='id')id=v;return this;},select(){return this;},maybeSingle(){return this;},
         abortSignal:async()=>{if(id==='expired')return {data:null};finished[id]=changes.state;return {data:{id}};}
       };
     }};
   }
 };
 const send=async(message,key)=>{if(key.endsWith('/failed'))throw Error('Delivery failed');return 'test-receipt';};
 const result=await dispatchCustomerEmails(store,null,{env,send});
 assert.deepEqual(finished,{sent:'sent',failed:'pending',withdrawn:'cancelled',review:'review'});
 assert.deepEqual(result,{state:'processed',sent:1,cancelled:1,failed:3});
});

test('the scheduled mail worker requires its bearer secret and cannot deliver from previews',async t=>{
 const {default:handler}=await import('../api/customer-mail.js');
 const before={...process.env};
 t.after(()=>{process.env=before;});
 process.env.VERCEL_ENV='preview';process.env.CRON_SECRET=randomUUID();
 const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.body=data;},end(){}};
 const request=authorization=>handler({method:'GET',headers:{authorization},query:{}},res);
 await request();assert.equal(res.code,401);
 await request('Bearer '+randomUUID());assert.equal(res.code,401);
 await request('Bearer '+process.env.CRON_SECRET);assert.equal(res.code,200);assert.equal(res.body.state,'disabled');
 const config=JSON.parse(await readFile('vercel.json','utf8'));
 assert.ok(config.crons.some(c=>c.path==='/api/customer-mail'&&c.schedule==='*/15 * * * *'));
});
