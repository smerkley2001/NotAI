import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {cancelAndRefund,reviewCancellation,reconcileCancellations} from '../lib/order-cancellation.js';
import {externalId} from '../lib/printful.js';

test('cancellation holds production, cancels the supplier and refunds once with recoverable outcomes',async t=>{
  const pg=new PGlite();t.after(()=>pg.close());
  await pg.exec(`
    create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;create table auth.users(id uuid primary key,email text,is_anonymous boolean default false,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  `);
  for(const name of (await readdir('supabase/migrations')).filter(n=>n.endsWith('.sql')).sort())
    await pg.exec(await readFile('supabase/migrations/'+name,'utf8'));
  const owner=randomUUID(),buyer=randomUUID(),profile=randomUUID();
  const query=async(sql,args=[]) => (await pg.query(sql,args)).rows;
  await query("insert into auth.users(id,email) values($1,'owner@example.invalid'),($2,'buyer@example.invalid')",[owner,buyer]);
  await query('insert into shop_owners(auth_user_id) values($1)',[owner]);
  await query("insert into profiles(id,auth_user_id,full_name) values($1,$2,'Buyer')",[profile,buyer]);
  const design=randomUUID(),revision=randomUUID();
  await query('insert into designs(id,user_id) values($1,$2)',[design,profile]);
  await query("insert into design_revisions(id,design_id,user_id,revision_number,line1,line2,icon_key,font_key,accent_color,shirt_color) values($1,$2,$3,1,'Hi','World','star','modern','#18724B','black')",[revision,design,profile]);
  const variant=(await query("select id from product_variants limit 1"))[0].id;
  const store={
    async rpc(fn,params){
      try{
        const keys=Object.keys(params);
        const rows=await query('select '+fn+'('+keys.map((k,i)=>k+' => $'+(i+1)).join(',')+') as result',Object.values(params));
        return {data:rows[0].result};
      }catch(error){return {error};}
    },
    from(table){
      const conditions=[],values=[];let singular=false,updates=null,sort='',limit='';
      const api={
        select(){return api;},eq(k,v){values.push(v);conditions.push(k+'=$'+values.length);return api;},
        not(k,_op,_v){conditions.push(k+' is not null');return api;},
        order(k){sort=' order by '+k+' nulls first';return api;},limit(n){limit=' limit '+n;return api;},
        update(v){updates=v;return api;},single(){singular=true;return api;},maybeSingle(){singular=true;return api;},
        async then(resolve){
          try{
            let sql='select * from '+table;
            if(updates){
              const pairs=Object.entries(updates).map(([key,value])=>{values.push(value);return key+'=$'+values.length;});
              sql='update '+table+' set '+pairs.join(',');
            }
            sql+=' where '+(conditions.join(' and ')||'true')+(updates?' returning *':sort+limit);
            const rows=await query(sql,values);resolve({data:singular?rows[0]||null:rows});
          }catch(error){resolve({error});}
        }
      };return api;
    }
  };
  async function fixture(mapped=false){
    const id=randomUUID(),item=randomUUID(),shirt=randomUUID(),calls=[],refunds=[];
    await query("insert into orders(id,user_id,idempotency_key,subtotal_minor,shipping_minor,tax_minor,credit_minor,total_minor,contact_email,shipping_address,stripe_payment_intent,payment_status) values($1,$2,$3,1000,100,100,200,1000,'buyer@example.invalid','{}',$4,'paid')",[id,profile,id,'pi_'+id]);
    await query("insert into order_items(id,order_id,user_id,revision_id,variant_id,quantity,unit_price_minor,product_snapshot,personalization_snapshot) values($1,$2,$3,$4,$5,1,1000,$6,'{}')",[item,id,profile,revision,variant,{fulfillment_provider:mapped?'Printful':'Manual'}]);
    await query("insert into shirts(id,order_item_id,user_id,unit_number,qr_state) values($1,$2,$3,1,'active')",[shirt,item,profile]);
    await query("insert into credit_ledger(user_id,amount_minor,kind,order_id,idempotency_key) values($1,-200,'spend',$2,$3)",[profile,id,'credit-spend:'+id]);
    const remote={id:123,store:456,external_id:externalId(id),status:'draft',shipments:[]};
    const f={id,item,shirt,calls,refunds,remote,refundStatus:'succeeded',loseRefund:false,loseDelete:false};
    const provider={storeId:'456',async call(method){
      calls.push(method);
      if(method==='DELETE'){remote.status='canceled';if(f.loseDelete)throw new Error('Supplier timeout');}
      return remote;
    }};
    const payments={
      paymentIntents:{retrieve:async()=>({id:'pi_'+id,status:'succeeded',currency:'usd',amount_received:1000,latest_charge:{id:'ch_'+id,paid:true,disputed:false}})},
      refunds:{
        list:async()=>({data:refunds,has_more:false}),
        create:async(params,opts)=>{
          calls.push('refund');assert.equal(opts.idempotencyKey,'notai-cancel:'+id+(params.metadata.retry_after?':after:'+params.metadata.retry_after:''));
          const refund={id:'re_'+id+'_'+refunds.length,amount:params.amount,status:f.refundStatus,metadata:params.metadata};refunds.push(refund);
          if(f.loseRefund)throw new Error('Stripe timeout');return refund;
        }
      }
    };
    f.run=(extra={})=>cancelAndRefund(store,payments,()=>provider,id,owner,{confirmed:true,reason:'Customer requested cancellation',refund_minor:Math.max(0,1000-refunds.filter(r=>!['failed','canceled'].includes(r.status)).reduce((a,r)=>a+r.amount,0)),...extra});
    f.payments=payments;return f;
  }
  const first=await fixture();
  await assert.rejects(first.run({confirmed:false}));assert.equal(first.calls.length,0);
  await assert.rejects(store.rpc('claim_order_cancellation',{}).then(r=>{if(r.error)throw r.error;}));
  assert.equal((await first.run()).state,'complete');
  assert.equal((await first.run()).state,'complete');assert.deepEqual(first.calls,['refund']);
  const order=(await query('select * from orders where id=$1',[first.id]))[0];
  assert.equal(order.payment_status,'refunded');assert.equal(order.fulfillment_status,'cancelled');assert.equal(order.refunded_minor,1000);
  assert.equal((await query("select count(*) as n from credit_ledger where order_id=$1 and kind='refund'",[first.id]))[0].n,1);
  assert.equal((await query('select qr_state from shirts where id=$1',[first.shirt]))[0].qr_state,'disabled');
  const supplier=await fixture(true);
  supplier.loseDelete=true;await assert.rejects(supplier.run(),/timeout/);assert.equal(supplier.calls.includes('refund'),false);
  await assert.rejects(query("select notai_private.printful_eligible($1)",[supplier.id]));
  supplier.loseDelete=false;assert.equal((await supplier.run()).state,'complete');
  assert.deepEqual(supplier.calls,['GET','DELETE','GET','refund']);
  const revised=await fixture(true);
  revised.loseDelete=true;await assert.rejects(revised.run(),/timeout/);revised.loseDelete=false;
  revised.refunds.push({id:'external',amount:250,status:'pending',metadata:{}});
  await assert.rejects(revised.run({refund_minor:1000}),/amount changed/);
  await assert.rejects(revised.run(),/pending refund/);
  assert.equal(revised.calls.includes('refund'),false);
  revised.refunds[0].status='succeeded';
  assert.equal((await revised.run()).state,'complete');
  assert.equal((await revised.run()).state,'complete');
  assert.deepEqual(revised.calls,['GET','DELETE','GET','refund']);
  assert.equal(revised.refunds[1].amount,750);
  assert.deepEqual(await query("select amount_minor,state from order_cancellations where order_id=$1",[revised.id]),
    [{amount_minor:750,state:'complete'}]);
  assert.deepEqual(await query("select amount_minor from credit_ledger where order_id=$1 and kind='refund'",[revised.id]),
    [{amount_minor:200}]);
  assert.equal((await query("select count(*) as n from order_events where order_id=$1 and event_type='cancellation_reconfirmed'",[revised.id]))[0].n,1);
  const busy=await fixture(true);busy.remote.status='inprocess';
  await assert.rejects(busy.run(),/Printful/);assert.equal(busy.calls.includes('refund'),false);
  assert.equal((await query('select fulfillment_status from orders where id=$1',[busy.id]))[0].fulfillment_status,'unfulfilled');
  const lost=await fixture();lost.loseRefund=true;await assert.rejects(lost.run(),/timeout/);
  assert.equal((await lost.run()).state,'complete');assert.deepEqual(lost.calls,['refund']);
  const pending=await fixture();pending.refundStatus='pending';
  assert.equal((await pending.run()).state,'refund_pending');
  assert.equal((await query('select payment_status from orders where id=$1',[pending.id]))[0].payment_status,'paid');
  pending.refunds[0].status='succeeded';
  assert.equal((await reconcileCancellations(store,pending.payments)).failed,0);
  assert.equal((await query('select state from order_cancellations where order_id=$1',[pending.id]))[0].state,'complete');
  const failed=await fixture();failed.refundStatus='failed';
  assert.equal((await failed.run()).state,'refund_failed');
  const retryId=(await reviewCancellation(store,failed.payments,failed.id)).retry_refund_id;
  assert.ok(retryId);await failed.run();assert.equal(failed.refunds.length,1);
  failed.refundStatus='succeeded';failed.loseRefund=true;
  await assert.rejects(failed.run({retry_refund_id:retryId}),/timeout/);
  failed.loseRefund=false;assert.equal((await failed.run({retry_refund_id:retryId})).state,'complete');
  assert.equal(failed.refunds.length,2);
  const partial=await fixture();partial.refunds.push({id:'previous',amount:250,status:'succeeded',metadata:{}});
  assert.equal((await reviewCancellation(store,partial.payments,partial.id)).refund_minor,750);
  assert.equal((await partial.run()).state,'complete');assert.equal(partial.refunds[1].amount,750);
  const manual=await fixture(),key=randomUUID();
  const record=(carrier,tracking)=>query('select record_shipment($1,$2,$3,$4,false) as id',[manual.id,carrier,tracking,key]);
  const [{id:shipment}]=await record('Carrier 1','A123');
  await assert.rejects(record('Carrier 2','A123'),{code:'NA409'});
  await assert.rejects(record('Carrier 1','B123'),{code:'NA409'});
  await query("select confirm_package_delivery($1,$2,null,null,$3,'A123')",[manual.id,shipment,owner]);
  assert.equal((await record(' Carrier 1 ',' A123 '))[0].id,shipment);
  assert.deepEqual(await query(`select o.fulfillment_status,s.tracking_number,s.delivered_at is not null as delivered,
    (select count(*) from order_events where order_id=o.id and event_type='shipment_recorded') as events
    from orders o join shipments s on s.order_id=o.id where o.id=$1`,[manual.id]),
    [{fulfillment_status:'delivered',tracking_number:'A123',delivered:true,events:1}]);
  const shipped=await fixture();
  await query("update orders set fulfillment_status='shipped' where id=$1",[shipped.id]);
  await assert.rejects(shipped.run(),/not shipped/);assert.equal(shipped.calls.length,0);
  await pg.exec('set role authenticated');
  await assert.rejects(query('select * from order_cancellations'));
  await assert.rejects(query('select claim_order_cancellation($1,$2,$3,1000,$4)',[first.id,owner,'Forged',randomUUID()]));
});
