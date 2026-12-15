import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutSession} from '../lib/checkout-session.js';

function fixture(options={}){
  const calls=[],requests=[];
  const order={id:'order-fixture',stripe_session_id:null,credit_minor:300,currency:'USD',
    subtotal_minor:2799,shipping_minor:options.shipping??500,contact_email:'buyer@example.invalid'};
  let requested=false,sessionId=options.sessionId||null;
  const store={
    async rpc(name,args){
      calls.push([name,args]);
      if(name==='claim_checkout')return {data:options.busy?null:{session_requested:requested,session_id:sessionId,generation:options.generation||0}};
      if(options.finishError)return {error:new Error('database unavailable')};
      return {data:true};
    },
    from(table){
      assert.equal(table,'orders');
      let update;
      const query={
        update(value){update=value;return query;},eq(){return query;},select(){return query;},
        async single(){
          calls.push(['update',update]);
          if(update.checkout_session_requested)requested=true;
          if(update.stripe_session_id){
            if(options.bindError)return {error:new Error('connection lost')};
            sessionId=update.stripe_session_id;
          }
          return {data:{id:order.id}};
        }
      };
      return query;
    }
  };
  const payments={
    coupons:{async create(){if(options.couponError)throw options.couponError;return {id:'coupon-fixture'};}},
    checkout:{sessions:{
      async create(params,opts){
        requests.push([params,opts]);
        if(options.error)throw options.error;
        return {id:'cs_fixture',url:'https://checkout.stripe.com/fixture',status:'open'};
      },
      async retrieve(id){assert.equal(id,sessionId);return {id,status:options.status||'open',url:'https://checkout.stripe.com/fixture'};}
    }}
  };
  const body={revision_id:'revision-fixture',variant_id:'variant-fixture',quantity:1,use_credit:true};
  return {calls,requests,options,run:()=>checkoutSession({store,payments,order,body,
    user:{id:'user-fixture',email:'changed@example.invalid'},returnOrigin:'https://example.invalid'})};
}
const lastFinish=f=>f.calls.filter(([k])=>k==='finish_checkout_attempt').at(-1)?.[1];

test('checkout uses the saved shipping rate and collects a U.S. address even when shipping is included',async()=>{
  for(const shipping of [0,599]){
    const f=fixture({shipping});
    await f.run();
    const [[session]]=f.requests;
    assert.equal(session.cancel_url,'https://example.invalid/order.html?id=order-fixture');
    assert.deepEqual(session.shipping_address_collection.allowed_countries,['US']);
    assert.equal(session.shipping_options.length,1);
    const rate=session.shipping_options[0].shipping_rate_data;
    assert.deepEqual(rate.fixed_amount,{amount:shipping,currency:'usd'});
    assert.equal(rate.display_name,shipping===0?'U.S. shipping included':'Shipping');
    assert.equal(session.line_items.length,1);
    assert.equal(session.line_items[0].price_data.unit_amount,2799);
    assert.equal(session.automatic_tax.enabled,true);
    assert.deepEqual(session.discounts,[{coupon:'coupon-fixture'}]);
  }
});

test('confirmed first session rejection releases credit and gift reservation',async()=>{
  const f=fixture({error:{type:'StripeInvalidRequestError',statusCode:400}});
  await assert.rejects(f.run(),{status:409});
  assert.equal(lastFinish(f).p_abandon,true);
});
test('failure before requesting a session can release its reservation',async()=>{
  const f=fixture({couponError:new Error('coupon service unavailable')});
  await assert.rejects(f.run(),{status:409});
  assert.equal(lastFinish(f).p_abandon,true);
  assert.equal(f.requests.length,0);
});
test('unknown provider outcome retries the same session without releasing reserved credit',async()=>{
  const f=fixture({error:new Error('network timeout')});
  await assert.rejects(f.run(),{status:503});
  assert.equal(lastFinish(f).p_abandon,false);
  delete f.options.error;
  assert.equal((await f.run()).id,'cs_fixture');
  assert.equal(f.requests[0][1].idempotencyKey,f.requests[1][1].idempotencyKey);
  assert.deepEqual(f.requests[0][0],f.requests[1][0]);
  assert.equal(f.requests[0][0].customer_email,'buyer@example.invalid');
});
test('a later rejection cannot release an earlier uncertain session',async()=>{
  const f=fixture({error:new Error('network timeout')});
  await assert.rejects(f.run(),{status:503});
  f.options.error={type:'StripeInvalidRequestError',statusCode:400};
  await assert.rejects(f.run(),{status:503});
  assert.equal(lastFinish(f).p_abandon,false);
});
test('binding failure preserves the session for safe replay',async()=>{
  const f=fixture({bindError:true});
  await assert.rejects(f.run(),{status:503});
  assert.equal(lastFinish(f).p_abandon,false);
  f.options.bindError=false;
  assert.equal((await f.run()).id,'cs_fixture');
});
test('a concurrent attempt cannot create or release a checkout',async()=>{
  const f=fixture({busy:true});
  await assert.rejects(f.run(),{status:503});
  assert.equal(f.requests.length,0);
  assert.equal(lastFinish(f),undefined);
});
test('known expiration releases the exact bound session',async()=>{
  const f=fixture({sessionId:'cs_expired',status:'expired'});
  await assert.rejects(f.run(),{status:409});
  assert.equal(lastFinish(f).p_abandon,true);
  assert.equal(lastFinish(f).p_expired_session,'cs_expired');
});
test('a completed session is preserved for its payment webhook',async()=>{
  const f=fixture({sessionId:'cs_paid',status:'complete'});
  await assert.rejects(f.run(),{status:409,checkout_state:'finished',order_id:'order-fixture'});
  assert.equal(lastFinish(f).p_abandon,false);
});
test('failed reservation cleanup keeps the same checkout retryable',async()=>{
  const f=fixture({couponError:new Error('unavailable'),finishError:true});
  await assert.rejects(f.run(),{status:503});
});

test('renewal uses a new Stripe key for the same order and returns to its detail page',async()=>{
  const f=fixture({generation:2});await f.run();
  const [session,options]=f.requests[0];assert.equal(options.idempotencyKey,'notai-order-order-fixture-2');
  assert.equal(session.metadata.checkout_generation,'2');assert.equal(session.cancel_url,'https://example.invalid/order.html?id=order-fixture');
});
