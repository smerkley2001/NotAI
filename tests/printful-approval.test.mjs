import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {readPrintfulCosts,previewPrintFiles,reviewPrintful,approvePrintful,reviewPrintfulRetry,approvePrintfulRetry,refreshPrintful,checkStripePayment} from '../lib/printful-orders.js';
import {printfulClient,externalId,placements,verifyDraft,costs} from '../lib/printful.js';
import {trackPrintfulAttempt} from '../lib/printful-errors.js';
import {garmentLayouts} from '../lib/printful-layout.js';
import {hookKey,ensureTrackingHook,receiveTracking,sameSecret} from '../lib/printful-tracking.js';

const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owner=uuid(1),other=uuid(2),profile=uuid(3),design=uuid(4),revision=uuid(5),variant=uuid(6);
const address={name:'Test Human',address:{line1:'123 Test Way',line2:null,city:'Austin',state:'TX',country:'US',postal_code:'78701'}};
const catalog={product_id:71,variant_printfiles:[{variant_id:4020,placements:{front:1,back:1}}],printfiles:[{printfile_id:1,width:1800,height:2400,dpi:150}]};
const usd=total=>({currency:'USD',subtotal:'30.00',shipping:'5.00',tax:'0.00',total});
// The adapter exercises the app's actual PostgreSQL transactions and order tables.
async function database(){
  const pg=new PGlite();
  await pg.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);");
  const files=await readdir('supabase/migrations');
  for(const name of files.filter(n=>n.endsWith('.sql')).sort())await pg.exec(await readFile('supabase/migrations/'+name,'utf8'));
  await pg.query('insert into auth.users(id,email) values ($1,$2),($3,$4)',[owner,'owner@example.invalid',other,'buyer@example.invalid']);
  await pg.query('insert into shop_owners(auth_user_id) values($1)',[owner]);
  await pg.query('insert into profiles(id,auth_user_id,full_name) values($1,$2,$3)',[profile,other,'Test Human']);
  await pg.query('insert into designs(id,user_id) values($1,$2)',[design,profile]);
  await pg.query("insert into design_revisions(id,design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color) values($1,$2,$3,1,'Test','Human','soccer','modern','#22b8ff','black')",[revision,design,profile]);
  await pg.query("insert into product_variants(id,sku,product_name,color_key,size_key,price_minor) values($1,'fixture-printful-2xl','Black tee','black','2XL',2799)",[variant]);
  await pg.exec('set role service_role');
  const query=async(sql,args=[]) => (await pg.query(sql,args)).rows;
  const rpc=async(fn,params)=>{
    try{
      const keys=Object.keys(params);
      const args=Object.values(params).map(v=>Array.isArray(v)?JSON.stringify(v):v);
      const rows=await query('select '+fn+'('+keys.map((k,i)=>k+' => $'+(i+1)).join(',')+') as result',args);
      return {data:rows[0].result};
    }catch(error){return {error};}
  };
  function from(table){
    const conditions=[],values=[];let singular=false,sort='';
    const api={
      select(){return api;},eq(key,v){values.push(v);conditions.push(key+'=$'+values.length);return api;},
      order(key){sort=' order by '+key;return api;},single(){singular=true;return api;},maybeSingle(){singular=true;return api;},
      async then(resolve,reject){
        try{
          const rows=await query('select * from '+table+' where '+conditions.join(' and ')+sort,values);
          if(table==='order_items')for(const row of rows)row.shirts=await query('select id,unit_number from shirts where order_item_id=$1',[row.id]);
          resolve({data:singular?rows[0]:rows});
        }catch(error){reject(error);}
      }
    };
    return api;
  }
  const storage={from:()=>({createSignedUrls:async paths=>({data:paths.map(path=>({path,signedUrl:'https://private.example.invalid/'+path+'?signed=test'}))})})};
  async function seed(n){
    const id=uuid(n),item=uuid(n+1),shirts=[uuid(n+2),uuid(n+3)];
    await query("insert into orders(id,user_id,idempotency_key,subtotal_minor,total_minor,contact_email,shipping_address,stripe_payment_intent) values($1::uuid,$2,($1::uuid)::text,5598,5598,'buyer@example.invalid',$3,$4)",[id,profile,address,'pi_test_'+n]);
    const snapshot={product_name:'Bella+Canvas 3001',size:'2XL',color:'black',fulfillment_provider:'Printful',provider_variant_id:'4020'};
    await query("insert into order_items(id,order_id,user_id,revision_id,variant_id,quantity,unit_price_minor,product_snapshot,personalization_snapshot) values($1,$2,$3,$4,$5,2,2799,$6,'{}')",[item,id,profile,revision,variant,snapshot]);
    for(const [i,shirt] of shirts.entries())await query('insert into shirts(id,order_item_id,user_id,unit_number) values($1,$2,$3,$4)',[shirt,item,profile,i+1]);
    await query("update orders set payment_status='paid' where id=$1",[id]);
    for(const [i,shirt] of shirts.entries())for(const side of ['front','back']){
      const hash=(side==='front'?'a':i?'b':'c').repeat(64);
      const path=id+'/'+item+'/notai-print-v1/'+(side==='back'?shirt+'/':'')+side+'-'+hash+'.png';
      await query("insert into order_print_files(order_id,shirt_id,side,format,storage_path,sha256,mime_type,byte_length,width_px,height_px,dpi,renderer_version) values($1,$2,$3,'png',$4,$5,'image/png',123,3000,3600,300,'notai-print-v1')",[id,shirt,side,path,hash]);
    }
    await query("update order_print_jobs set state='ready',ready_at=now() where order_id=$1",[id]);
    return id;
  }
  return {pg,query,seed,store:{from,rpc,storage}};
}
function fakeProvider(){
  const orders=new Map(),calls=[];let sequence=8900;
  const provider={storeId:'19166916',estimate:'35.00',actual:'35.00',loseConfirm:false,loseCreate:false,calls,orders,
    async call(method,path,body){
      calls.push([method,path]);
      if(path.startsWith('/mockup-generator'))return catalog;
      if(path==='/orders/estimate-costs')return {costs:usd(provider.estimate)};
      if(path.startsWith('/orders/@'))return structuredClone(orders.get(path.slice(9))||null);
      if(path==='/orders'&&method==='POST'){
        assert.equal(orders.has(body.external_id),false);
        const order={...structuredClone(body),id:++sequence,store:19166916,status:'draft',updated:100,costs:usd(provider.actual),shipments:[]};
        if(provider.calculating)order.costs.total=null;
        order.items.forEach((i,n)=>{i.id=n+11;i.files.forEach(f=>f.status='ok');});
        orders.set(body.external_id,order);
        if(provider.loseCreate){provider.loseCreate=false;throw Error('Lost draft response');}
        return structuredClone(order);
      }
      const v2=path.match(/^\/v2\/orders\/(\d+)(\/confirmation)?$/);
      if(v2){
        const order=[...orders.values()].find(o=>o.id===Number(v2[1]));assert.ok(order);
        if(v2[2]){
          assert.equal(method,'POST');assert.equal(order.status,'failed');
          if(provider.retryError)throw provider.retryError;
          order.status='pending';
          if(!provider.sameSecond)order.updated++;
          if(provider.loseRetryResponse)throw Error('Lost retry response');
        }else assert.equal(method,'GET');
        return {id:order.id,external_id:order.external_id,store_id:order.store,status:order.status,
          updated_at:new Date(order.updated*1000).toISOString(),costs:{...order.costs,calculation_status:'done'},...provider.v2Changes};
      }
      const match=path.match(/^\/orders\/(\d+)(\/confirm)?$/);
      assert.ok(match);
      const order=[...orders.values()].find(o=>o.id===Number(match[1]));assert.ok(order);
      if(match[2]){
        assert.equal(order.status,'draft');order.status='pending';order.updated++;
        if(provider.loseConfirm){provider.loseConfirm=false;throw Error('Lost confirm response');}
      }
      return structuredClone(order);
    }
  };
  return provider;
}
const paid=async()=>{};
test('a failed Printful order can be reviewed and explicitly reconfirmed on the same ID',async t=>{
  const {pg,store,query,seed}=await database();
  t.after(()=>pg.close());
  const pf=fakeProvider();
  const failed=async n=>{
    const id=await seed(n);
    await approvePrintful(store,pf,id,owner,(await reviewPrintful(store,pf,id)).quote_id,paid);
    const remote=pf.orders.get(externalId(id));remote.status='failed';remote.updated++;
    await refreshPrintful(store,pf,id,paid);
    return {id,remote};
  };
  const {id,remote}=await failed(2000);
  const review=()=>reviewPrintfulRetry(store,pf,id);
  const approve=(q,actor=owner,verify=paid)=>approvePrintfulRetry(store,pf,id,actor,q,verify);
  const posts=()=>pf.calls.filter(([method,path])=>method==='POST'&&path.endsWith('/confirmation'));
  remote.costs=usd('28.50');
  const quote=await review();
  assert.equal(quote.retry,true);assert.equal(quote.provider_id,remote.id);assert.equal(quote.cost.total,2850);
  await assert.rejects(approve(quote.quote_id,other));await assert.rejects(approve(uuid(999)));
  await assert.rejects(approve(quote.quote_id,owner,async()=>{throw Error('Payment disputed');}),/disputed/);
  pf.v2Changes={store_id:1};await assert.rejects(approve(quote.quote_id),/identity/);
  pf.v2Changes={costs:{...remote.costs,calculation_status:'calculating'}};await assert.rejects(review(),/cost/);
  pf.v2Changes={status:'pending'};await assert.rejects(review(),/no longer/);pf.v2Changes={};
  const filename=remote.items[0].files[1].filename;
  remote.items[0].files[1].filename='other.png';await assert.rejects(approve(quote.quote_id),/artwork/);
  remote.items[0].files[1].filename=filename;
  remote.costs=usd('30.00');await assert.rejects(approve(quote.quote_id),/quote/);
  const expired=await review();
  await query("update printful_submissions set quoted_at=now()-interval '16 minutes' where order_id=$1",[id]);
  await assert.rejects(approve(expired.quote_id),/quote/);
  const fresh=await review();
  await receiveTracking(store,pf,{type:'order_updated',store:remote.store,data:{order:{id:remote.id}}},paid);
  assert.equal(posts().length,0);
  pf.sameSecond=true;
  const both=await Promise.allSettled([approve(fresh.quote_id),approve(fresh.quote_id)]);
  assert.equal(both.filter(result=>result.status==='fulfilled').length,1);
  assert.deepEqual(posts(),[['POST','/v2/orders/'+remote.id+'/confirmation']]);
  assert.equal(pf.calls.filter(([m,path])=>m==='POST'&&path==='/orders').length,1);
  const saved=(await query('select provider_status,state,approved_minor from printful_submissions where order_id=$1',[id]))[0];
  assert.equal(saved.provider_status,'pending');assert.equal(saved.state,'submitted');assert.equal(Number(saved.approved_minor),3000);
  await assert.rejects(approve(fresh.quote_id));assert.equal(posts().length,1);
  assert.equal((await query("select id from order_events where event_type='printful_retry_approved' and order_id=$1",[id])).length,1);

  pf.sameSecond=false;
  const next=await failed(2100);
  const retry=async()=>approvePrintfulRetry(store,pf,next.id,owner,(await reviewPrintfulRetry(store,pf,next.id)).quote_id,paid);
  pf.retryError=Object.assign(Error('Billing method missing'),{printfulDiagnostic:{stage:'confirm',http:402,code:'PaymentFailed',detail:'Billing method missing'}});
  await assert.rejects(trackPrintfulAttempt(store,next.id,'approval',retry),/Billing method missing/);
  assert.equal((await query("select code from printful_order_errors where order_id=$1 and stage='confirm'",[next.id]))[0].code,'PaymentFailed');
  pf.retryError=Error('Uncertain transport');
  await assert.rejects(retry(),/Uncertain transport/);
  await assert.rejects(reviewPrintfulRetry(store,pf,next.id),/already being checked/);
  await query("update printful_submissions set retry_requested_at=now()-interval '3 minutes' where order_id=$1",[next.id]);
  pf.retryError=null;pf.loseRetryResponse=true;pf.sameSecond=true;
  await assert.rejects(retry(),/Lost retry response/);
  const sent=posts().length;
  await refreshPrintful(store,pf,next.id,paid);
  await assert.rejects(reviewPrintfulRetry(store,pf,next.id));assert.equal(posts().length,sent);
  assert.equal((await query('select state from printful_submissions where order_id=$1',[next.id]))[0].state,'submitted');

  const shipped=await failed(2200);
  const old=await reviewPrintfulRetry(store,pf,shipped.id);
  await query("insert into shipments(order_id,user_id,provider_shipment_id) values($1,$2,'printful:fixture:1')",[shipped.id,profile]);
  await assert.rejects(approvePrintfulRetry(store,pf,shipped.id,owner,old.quote_id,paid));
  await query("update orders set payment_status='refunded',refunded_minor=total_minor where id=$1",[shipped.id]);
  await assert.rejects(reviewPrintfulRetry(store,pf,shipped.id));assert.equal(posts().length,sent);
  await pg.exec('set role authenticated');
  await assert.rejects(query("select quote_printful_retry($1,1,1,repeat('a',64),1200)",[id]),/permission denied/);
  await assert.rejects(query("select claim_printful_retry($1,1,1,repeat('a',64),1200,$2,$3)",[id,old.quote_id,owner]),/permission denied/);
});
test('failed submissions retain their identity, diagnostics and a fresh owner approval path',async t=>{
  const {pg,store,query,seed}=await database();
  t.after(()=>pg.close());
  const provider=fakeProvider(),id=await seed(1300);
  const original=await reviewPrintful(store,provider,id);
  await approvePrintful(store,provider,id,owner,original.quote_id,paid);
  const remote=provider.orders.get(externalId(id));
  const status=async()=> (await query('select fulfillment_status from orders where id=$1',[id]))[0].fulfillment_status;
  const submitted=()=>provider.calls.filter(([,path])=>path.endsWith('/confirm')).length;
  const before=provider.calls.length;
  assert.deepEqual(await readPrintfulCosts(store,provider,id),{total:3500,breakdown:{subtotal:3000,shipping:500,tax:0}});
  assert.deepEqual(provider.calls.slice(before),[['GET','/orders/'+remote.id]]);
  await assert.rejects(readPrintfulCosts(store,{...provider,call:async()=>({...remote,id:remote.id+1})},id),/ID changed/);

  remote.status='failed';remote.updated++;
  const event={type:'order_failed',store:Number(provider.storeId),created:1200,
    data:{order:{id:remote.id},code:'FileUnavailable',reason:'Download failed at https://example.invalid/art?token=private'}};
  await receiveTracking(store,provider,event,paid);
  await receiveTracking(store,provider,event,paid);
  assert.equal(await status(),'unfulfilled');
  assert.equal(submitted(),1);
  const errors=await query('select code,detail from printful_order_errors where order_id=$1 order by stage',[id]);
  assert.deepEqual(errors.map(e=>e.code),['FileUnavailable','failed']);
  assert.equal(errors[0].detail,'Download failed at [link]');
  await query('select sync_printful_order($1,$2,$3,$4,$5)',[id,remote.id,'pending',remote.updated,'[]']);
  assert.equal(await status(),'unfulfilled');
  remote.status='draft';remote.updated++;
  await refreshPrintful(store,provider,id,paid);
  assert.equal(submitted(),1);
  const row=(await query('select state,provider_id,quote_id,submitted_at from printful_submissions where order_id=$1',[id]))[0];
  assert.equal(row.state,'awaiting_approval');assert.equal(Number(row.provider_id),remote.id);
  assert.equal(row.quote_id,null);assert.equal(row.submitted_at,null);
  await assert.rejects(approvePrintful(store,provider,id,owner,original.quote_id,paid));
  const fresh=await reviewPrintful(store,provider,id);
  await approvePrintful(store,provider,id,owner,fresh.quote_id,paid);
  assert.equal(provider.calls.filter(([m,path])=>m==='POST'&&path==='/orders').length,1);
  assert.equal(submitted(),2);assert.equal(await status(),'in_production');
  remote.status='partial';remote.updated++;
  remote.shipments=[{id:75,shipped_at:1200,items:[{item_id:11,quantity:1}]}];
  await refreshPrintful(store,provider,id,paid);
  remote.status='failed';remote.updated++;
  await refreshPrintful(store,provider,id,paid);
  assert.equal(await status(),'partially_shipped');
  const badClient=printfulClient({VERCEL_ENV:'production',PRINTFUL_TOKEN:'local-credential',PRINTFUL_STORE_ID:'42'},
    async()=>new Response(JSON.stringify({code:400,error:{reason:'BadRequest',message:'File https://invalid.example/a?key=private for wearer@example.invalid'}}),
      {status:400,headers:{'x-request-id':'request-123'}}));
  const fail=()=>trackPrintfulAttempt(store,id,'approval',()=>badClient.call('POST','/orders/123/confirm'));
  await assert.rejects(fail);await assert.rejects(fail);
  const rows=await query("select stage,code,http_status,request_id,detail from printful_order_errors where stage='confirm' and order_id=$1",[id]);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0],{stage:'confirm',code:'BadRequest',http_status:400,request_id:'request-123',detail:'File [link] for [email]'});
  await pg.exec('set role authenticated');
  await assert.rejects(query('select * from printful_order_errors'),/permission denied/);
  await assert.rejects(query("select record_printful_error($1,'status',null,null,null,'x',null,null)",[id]),/permission denied/);
});

test('owner finances show the saved quote, distinguish missing and reconciled costs, and isolate orders',async t=>{
  const {pg,store,query,seed}=await database();
  t.after(()=>pg.close());
  const id=await seed(1400),otherOrder=await seed(1500);
  await reviewPrintful(store,fakeProvider(),id);
  async function report(order,offset=0){
    return (await query("select public.finance_report('2025-01-01','2035-01-01',$1,$2) as data",[offset,order]))[0].data;
  }
  await pg.exec('set role authenticated');
  await query("select set_config('request.jwt.claim.sub',$1,false)",[other]);
  await assert.rejects(report(id),/Owner access required/);
  await query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  const first=await report(id);
  assert.equal(first.cost_sources.printful.quote_minor,3500);
  assert.equal(first.cost_sources.cogs_actual,false);assert.equal(first.cost_sources.fees_actual,false);
  assert.equal(first.orders[0].gross_profit,null);
  assert.equal((await report(otherOrder)).cost_sources.printful.quote_minor,null);
  let n=1600;
  const entry=async(data)=>(await query('select finance_record($1::jsonb) as id',[JSON.stringify({request_key:uuid(++n),
    order_id:id,category:'cogs_product',basis:'estimate',amount_minor:500,occurred_on:'2026-12-01',note:'Test cost',...data})]))[0].id;
  const manual=await entry({});
  assert.equal((await report(id)).orders[0].cogs_estimate,500);
  assert.equal((await report(id)).cost_sources.printful.quote_minor,3500);
  await entry({reverses_id:manual});
  assert.equal((await report(id)).cost_sources.cogs_estimate,false);
  await entry({basis:'actual'});await entry({basis:'actual',amount_minor:-500});
  const net=await report(id,20);
  assert.equal(net.cost_sources.cogs_actual,true);assert.deepEqual(net.entries,[]);
  assert.equal((await report(id)).orders[0].cogs_actual,0);
  const review=(version,tax=null)=>query('select finance_review($1,true,true,$2,$3)',[id,tax,version]);
  await assert.rejects(review(first.orders[0].review_version),{code:'40001'});
  const currentVersion=(await report(id)).orders[0].review_version;
  await review(currentVersion);
  await assert.rejects(review(currentVersion),{code:'40001'});
  const complete=(await report(id)).orders[0];
  assert.equal(complete.gross_profit,complete.net_revenue);
  assert.equal(complete.fees_complete,true);assert.equal(complete.fees_actual,0);
  await pg.exec('set role service_role');
  await query("update orders set payment_status='partially_refunded',refunded_minor=200 where id=$1",[id]);
  await pg.exec('set role authenticated');
  await assert.rejects(review(complete.review_version,0),{code:'40001'});
  const refunded=(await report(id)).orders[0];
  await review(refunded.review_version,0);
  const checked=(await report(id)).orders[0];
  await entry({basis:'actual',amount_minor:250});
  await assert.rejects(review(checked.review_version,0),{code:'40001'});
  assert.equal((await report(id)).orders[0].cogs_complete,false);
  assert.equal((await query("select has_function_privilege('authenticated','public.finance_review(uuid,boolean,boolean,bigint)','execute') as allowed"))[0].allowed,false);
});
test('an expired pre-checkpoint approval reconciles Printful without submitting or reusing approval',async t=>{
  const {pg,store,query,seed}=await database();
  t.after(()=>pg.close());
  const pf=fakeProvider();
  for(const [n,status] of [[1800,null],[1900,'draft'],[2000,'pending']]){
    const id=await seed(n),q=await reviewPrintful(store,pf,id);
    const row=async()=> (await query('select * from printful_submissions where order_id=$1',[id]))[0];
    const {quote_hash}=await row();
    const {data:claim,error}=await store.rpc('claim_reviewed_printful',{p_order:id,p_quote:q.quote_id,p_hash:quote_hash,p_owner:owner,p_loss:null});
    assert.ifError(error);
    const refresh=()=>refreshPrintful(store,pf,id,paid);
    await assert.rejects(refresh(),/no submitted/);
    await assert.rejects(query('select recover_printful_approval($1,$2,null)',[id,claim.lease]),/approval changed/);
    await query("update printful_submissions set lease_until=now()-interval '1 second' where order_id=$1",[id]);
    await assert.rejects(query('select recover_printful_approval($1,$2,null)',[id,uuid(750)]),/approval changed/);
    const ext=externalId(id);
    const remote={id:n,external_id:ext,store:0,status,updated:123,costs:usd('35.00'),shipments:[]};
    pf.orders.set(ext,remote);
    await assert.rejects(refresh(),/identity/);
    assert.equal((await row()).state,'submitting');
    if(status)remote.store=Number(pf.storeId);else pf.orders.delete(ext);
    const before=pf.calls.length;
    await refresh();
    assert.deepEqual(pf.calls.slice(before),[['GET','/orders/@'+ext]]);
    const recovered=await row();
    assert.equal(recovered.state,status==='pending'?'submitted':'awaiting_approval');
    assert.equal(recovered.lease_id,null);assert.equal(recovered.quote_id,null);
    assert.equal(recovered.provider_id,status?n:null);
    if(status!=='pending'){
      await assert.rejects(approvePrintful(store,pf,id,owner,q.quote_id,paid),/expired/);
      const fresh=await reviewPrintful(store,pf,id);
      assert.notEqual(fresh.quote_id,q.quote_id);
      await query("select claim_order_cancellation($1,$2,'Cancel after recovery',5598,$3)",[id,owner,uuid(n+5)]);
    }
  }
});
test('paid Printful orders require individual approval and recover without duplicate costs or shipments',async t=>{
  const {pg,store,query,seed}=await database();
  t.after(()=>pg.close());
  const pf=fakeProvider(),id=await seed(100);
  const get=async(id)=> (await query('select * from printful_submissions where order_id=$1',[id]))[0];
  assert.equal((await get(id)).state,'awaiting_approval');assert.equal(pf.calls.length,0);
  const review=(id)=>reviewPrintful(store,pf,id);
  const approve=(id,q,actor=owner,verify=paid)=>approvePrintful(store,pf,id,actor,q,verify);
  const a=await review(id);
  assert.equal(a.paid_minor,5598);assert.equal(a.cost.total,3500);assert.equal(a.units.length,2);assert.equal(a.units[0].front,a.units[1].front);assert.notEqual(a.units[0].back,a.units[1].back);
  assert.equal(pf.orders.size,0);
  await assert.rejects(approve(id,a.quote_id,other));assert.equal(pf.orders.size,0);
  await assert.rejects(approve(id,uuid(900)));assert.equal(pf.orders.size,0);
  const results=await Promise.allSettled([approve(id,a.quote_id),approve(id,a.quote_id)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const remote=pf.orders.get(externalId(id));
  assert.equal(remote.items.length,2);assert.notEqual(remote.items[0].files[1].url,remote.items[1].files[1].url);assert.equal(remote.items[0].variant_id,4020);
  assert.deepEqual(remote.items[0].files[0].position,{area_width:1800,area_height:2400,width:1500,height:1800,top:0,left:150,limit_to_print_area:true});
  assert.equal((await get(id)).state,'submitted');
  await assert.rejects(approve(id,a.quote_id));assert.equal(pf.calls.filter(c=>c[1].endsWith('/confirm')).length,1);

  remote.shipments=[{id:700,carrier:'UPS',tracking_number:'PKG1',tracking_url:'https://carrier.example/1',shipped_at:1000,items:[{item_id:11,quantity:1}]}];remote.status='partial';remote.updated++;
  const event={type:'package_shipped',store:19166916,data:{order:{id:remote.id},shipment:{tracking_number:'untrusted'}}};
  assert.equal(await receiveTracking(store,pf,{...event,store:123}),'ignored');
  await receiveTracking(store,pf,event);await receiveTracking(store,pf,event);
  assert.equal((await query('select fulfillment_status from orders where id=$1',[id]))[0].fulfillment_status,'partially_shipped');
  assert.deepEqual((await query('select tracking_number from shipments')).map(s=>s.tracking_number),['PKG1']);
  remote.shipments.push({id:701,carrier:'USPS',tracking_number:'PKG2',tracking_url:'https://carrier.example/2',shipped_at:1001,items:[{item_id:12,quantity:1}]});
  remote.status='fulfilled';remote.updated++;
  await receiveTracking(store,pf,event);
  assert.equal((await query('select fulfillment_status from orders where id=$1',[id]))[0].fulfillment_status,'shipped');
  assert.equal((await query('select * from shipment_shirts')).length,2);
  assert.equal((await query('select * from shipments')).length,2);

  const returned={...event,type:'package_returned',data:{order:{id:remote.id},shipment:{id:701},reason:'Address unavailable'}};
  assert.equal(await receiveTracking(store,pf,returned),'updated');
  await receiveTracking(store,pf,{...returned,data:{...returned.data,reason:'Duplicate'}});
  assert.equal((await query('select return_reason from shipments where returned_at is not null'))[0].return_reason,'Address unavailable');
  await assert.rejects(receiveTracking(store,pf,{...returned,data:{...returned.data,shipment:{id:999}}}),e=>e.status===503);
  const higher=await seed(200);const first=await review(higher);pf.actual='39.75';
  await assert.rejects(approve(higher,first.quote_id),/cost increased/);
  assert.equal(pf.orders.get(externalId(higher)).status,'draft');
  const again=await review(higher);assert.equal(again.cost.total,3975);
  await approve(higher,again.quote_id);assert.equal(pf.orders.size,2);

  const interrupted=await seed(300);pf.actual='35.00';pf.loseCreate=true;
  await assert.rejects(approve(interrupted,(await review(interrupted)).quote_id),/Lost draft/);
  const savedId=pf.orders.get(externalId(interrupted)).id;pf.loseConfirm=true;
  await assert.rejects(approve(interrupted,(await review(interrupted)).quote_id),/Lost confirm/);
  await refreshPrintful(store,pf,interrupted);
  assert.equal((await get(interrupted)).state,'submitted');assert.equal((await get(interrupted)).provider_id,savedId);
  assert.equal(pf.calls.filter(c=>c[1]==='/orders/'+savedId+'/confirm').length,1);

  const changed=await seed(400);const old=await review(changed);
  await query("update orders set shipping_address=jsonb_set(shipping_address,'{name}','\"Different person\"') where id=$1",[changed]);
  await assert.rejects(approve(changed,old.quote_id));assert.equal(pf.orders.has(externalId(changed)),false);
  const expired=await review(changed);await query("update printful_submissions set quoted_at=now()-interval '16 minutes' where order_id=$1",[changed]);
  await assert.rejects(approve(changed,expired.quote_id));
  const refundQuote=await review(changed);let checks=0;
  await assert.rejects(approve(changed,refundQuote.quote_id,owner,async()=>{if(++checks===2)await query("update orders set payment_status='refunded',refunded_minor=5598 where id=$1",[changed]);}));
  assert.equal(pf.orders.get(externalId(changed)).status,'draft');
  const delayed=await seed(600);pf.calculating=true;
  assert.equal((await approve(delayed,(await review(delayed)).quote_id)).state,'waiting_for_printful');
  const delayedDraft=pf.orders.get(externalId(delayed));assert.equal(delayedDraft.status,'draft');
  delayedDraft.costs=usd('34.99');delayedDraft.updated++;pf.calculating=false;
  const delayedEvent={type:'order_updated',store:19166916,data:{order:{id:delayedDraft.id}}};
  await receiveTracking(store,pf,delayedEvent,paid);await receiveTracking(store,pf,delayedEvent,paid);
  assert.equal((await get(delayed)).state,'submitted');assert.equal(pf.calls.filter(c=>c[1]==='/orders/'+delayedDraft.id+'/confirm').length,1);
  const delayedHigher=await seed(700);pf.calculating=true;
  await approve(delayedHigher,(await review(delayedHigher)).quote_id);
  const expensive=pf.orders.get(externalId(delayedHigher));expensive.costs=usd('79.00');expensive.updated++;
  await assert.rejects(refreshPrintful(store,pf,delayedHigher,paid),/cost increased/);
  assert.equal((await get(delayedHigher)).review_reason,'price_changed');assert.equal(expensive.status,'draft');
  await refreshPrintful(store,pf,delayedHigher,paid);assert.equal(expensive.status,'draft');
  const stale=await seed(800);
  await approve(stale,(await review(stale)).quote_id);
  await query("update printful_submissions set approved_at=now()-interval '49 hours' where order_id=$1",[stale]);
  const staleDraft=pf.orders.get(externalId(stale));staleDraft.costs=usd('34.00');staleDraft.updated++;
  await refreshPrintful(store,pf,stale,paid);
  assert.equal((await get(stale)).state,'awaiting_approval');assert.equal(staleDraft.status,'draft');
  pf.calculating=false;
  const lossOrder=await seed(900);
  pf.estimate='70.00';pf.actual='70.00';
  const lossQuote=await review(lossOrder);
  assert.equal(lossQuote.margin.net,5598-7000-192);
  await assert.rejects(approve(lossOrder,lossQuote.quote_id));
  await assert.rejects(approvePrintful(store,pf,lossOrder,owner,lossQuote.quote_id,paid,1));
  await approvePrintful(store,pf,lossOrder,owner,lossQuote.quote_id,paid,-lossQuote.margin.net);
  assert.equal((await get(lossOrder)).state,'submitted');
  assert.equal((await query("select count(*)::int n from order_events where order_id=$1 and event_type='fulfillment_loss_accepted'",[lossOrder]))[0].n,1);
  const manual=await seed(500);
  await assert.rejects(query("update orders set fulfillment_status='in_production' where id=$1",[manual]),/Fulfillment desk/);
  await assert.rejects(query("insert into shipments(order_id,user_id,provider_shipment_id) values($1,$2,'manual:test')",[manual,profile]),/Fulfillment desk/);
  await pg.exec('set role authenticated');
  await assert.rejects(query('select * from printful_submissions'),/permission denied/);
  await assert.rejects(query('select claim_printful_approval($1,$2,$3,$4)',[manual,owner,uuid(77),'a'.repeat(64)]),/permission denied/);
});
test('provider wiring and payment checks fail closed',async()=>{
  assert.throws(()=>printfulClient({VERCEL_ENV:'preview',PRINTFUL_TOKEN:'test',PRINTFUL_STORE_ID:'12'}),/production/);
  const order={stripe_payment_intent:'pi_test',currency:'USD',total_minor:5598};
  const base={status:'succeeded',amount_received:5598,currency:'usd',latest_charge:{paid:true,disputed:false,refunded:false,amount_refunded:0}};
  const stripe=data=>({paymentIntents:{retrieve:async()=>data}});
  await checkStripePayment(stripe(base),order);
  for(const payment of [{...base,status:'canceled'},{...base,amount_received:3},{...base,latest_charge:{...base.latest_charge,amount_refunded:100}},{...base,latest_charge:{...base.latest_charge,disputed:true}}])await assert.rejects(checkStripePayment(stripe(payment),order));
  assert.throws(()=>placements(catalog,123),/compatible/);
  assert.throws(()=>verifyDraft({status:'draft',shipping:'STANDARD',items:[],recipient:{}},{recipient:{name:'Test'},units:[]}),/delivery/);
  const secret='local-integration-secret-of-sufficient-length';let saved;
  const p={call:async(method,path,body)=>{assert.equal(path,'/webhooks');if(method==='POST')saved=body;return saved;}};
  assert.equal(await ensureTrackingHook(p,secret),'connected');assert.equal(await ensureTrackingHook(p,secret),'connected');
  assert.ok(sameSecret(new URL(saved.url).searchParams.get('hook'),hookKey(secret)));assert.equal(sameSecret('no',hookKey(secret)),false);
  saved={url:'https://elsewhere.example/events',types:['package_shipped']};assert.equal(await ensureTrackingHook(p,secret),'another_store_callback');
});

test('archived proofs and a delayed estimate can be reviewed without creating or approving an order',async()=>{
  const {pg,query,seed,store}=await database();
  try{
    const id=await seed(900),second=await seed(1000),taskId=uuid(777);
    const proofs=await previewPrintFiles(store,id);
    assert.equal(proofs.units.length,2);
    assert.equal(proofs.units[0].front,proofs.units[1].front);
    assert.notEqual(proofs.units[0].back,proofs.units[1].back);
    let completed=false,creationCount=0;
    const provider=printfulClient({VERCEL_ENV:'production',PRINTFUL_TOKEN:'test-credential',PRINTFUL_STORE_ID:'19166916'},async(url,options)=>{
      const path=new URL(url).pathname,body=options.body&&JSON.parse(options.body);
      let response;
      if(path==='/mockup-generator/printfiles/71')response={code:200,result:catalog};
      else if(path==='/orders/estimate-costs')response={code:200,result:{costs:{currency:null,total:null},retail_costs:usd(66)}};
      else if(path==='/v2/order-estimation-tasks'&&options.method==='POST'){
        creationCount++;
        assert.equal(body.order_items.length,2);
        assert.deepEqual(body.order_items[0].placements.map(p=>[p.placement,p.technique,p.layers[0].url]),[
          ['front','dtg',proofs.units[0].front],['back','dtg',proofs.units[0].back]]);
        assert.equal(body.order_items[1].placements[1].layers[0].url,proofs.units[1].back);
        assert.deepEqual(body.order_items[0].placements[0].layers[0].position,{width:10,height:12,left:1,top:0});
        response={data:{id:taskId,status:'pending',costs:null}};
      }else{
        assert.equal(path,'/v2/order-estimation-tasks');assert.equal(options.method,'GET');
        assert.equal(new URL(url).searchParams.get('id'),taskId);
        response={data:{id:taskId,status:completed?'completed':'pending',costs:completed?usd('32.4700'):null}};
      }
      return Response.json(response);
    });
    const pending=await reviewPrintful(store,provider,id);
    assert.equal(pending.pending,true);assert.equal(pending.quote_id,undefined);
    const ticket=pending.estimate_ticket;
    await assert.rejects(reviewPrintful(store,provider,second,ticket),/expired or the order changed/);
    await assert.rejects(reviewPrintful(store,provider,id,{...ticket,id:uuid(778)}),/expired or the order changed/);
    const waiting=await reviewPrintful(store,provider,id,ticket);
    assert.deepEqual(waiting.estimate_ticket,ticket);
    const state=()=>query('select quoted_at,approved_at,provider_id from printful_submissions where order_id=$1',[id]);
    assert.deepEqual((await state())[0],{quoted_at:null,approved_at:null,provider_id:null});
    completed=true;
    const ready=await reviewPrintful(store,provider,id,ticket);
    assert.equal(ready.cost.total,3247);assert.ok(ready.quote_id);assert.equal(creationCount,1);
    assert.equal((await state())[0].approved_at,null);
  }finally{await pg.close();}
});

test('costs accept cents represented as numbers or strings and require a positive USD total',()=>{
  assert.equal(costs({currency:'USD',total:19.1+0.2,tax:'1.2300',vat:''}).total,1930);
  for(const total of [0,-1,'','2.525',3.14159,null,'2e1',Infinity])
    assert.throws(()=>costs({currency:'USD',total}));
  assert.throws(()=>costs({currency:'CAD',total:30}),/currency/);
});

test('garment preview applies each side’s submitted placement to its matching variant template',()=>{
  const t={template_width:800,template_height:1000,print_area_width:400,print_area_height:600,
    print_area_left:200,print_area_top:300,image_url:'https://images.example/black.png',is_template_on_front:true,printfile_id:1};
  const templates={variant_mapping:[{variant_id:4020,templates:[{placement:'front',template_id:8},{placement:'back',template_id:9}]}],
    templates:[{...t,template_id:8},{...t,template_id:9,print_area_top:200,background_url:'https://images.example/back.png'}]};
  const {front,back}=garmentLayouts(catalog,templates,[4020])[4020];
  assert.equal(front.aspect,0.8);assert.equal(front.top,30);assert.equal(back.top,20);
  assert.ok(Math.abs(front.left-(200+400/12)/8)<1e-9);assert.equal(front.height,45);
  assert.equal(back.background,'https://images.example/back.png');assert.equal(back.overlay,true);
  templates.templates[1].printfile_id=99;assert.equal(garmentLayouts(catalog,templates,[4020])[4020].back,null);
});
