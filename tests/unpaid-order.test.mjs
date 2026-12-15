import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverOrder,unpaidState,inspectCheckout,reviewMissingCheckout,attachVerifiedSession} from '../lib/unpaid-order.js';

function fixture(overrides={}){
  const order={id:'order',payment_status:'pending',fulfillment_status:'unfulfilled',stripe_session_id:'cs_existing',checkout_generation:0};
  const session={id:'cs_existing',client_reference_id:'order',metadata:{order_id:'order'},status:'open',payment_status:'unpaid',url:'https://checkout.stripe.com/test'};
  const calls=[];
  const context={order,session,user:{id:'buyer'},verifySelection:async()=>{calls.push('stock');},
    openSession:async o=>{calls.push('open:'+o.id);return {url:'https://checkout.stripe.com/new'};},
    store:{rpc:async(name,args)=>{assert.equal(name,'change_unpaid_checkout');assert.equal(args.p_auth_user,'buyer');calls.push(args.p_action);return {data:order};}},
    stripe:{checkout:{sessions:{expire:async()=>{calls.push('expire');return {...session,status:'expired'};},
      retrieve:async()=>({...session,status:'complete',payment_status:'paid'})}}},...overrides};
  return {context,calls,run:action=>recoverOrder({...context,action})};
}
test('continue an existing unpaid session without reserving another order',async()=>{
  const f=fixture();assert.equal((await f.run('resume')).url,f.context.session.url);assert.deepEqual(f.calls,['stock']);
});
test('a verified expiration renews the same order and checks stock before reserving credit',async()=>{
  const f=fixture();f.context.session.status='expired';f.context.order.payment_status='failed';
  assert.equal((await f.run('resume')).state,'checkout');assert.deepEqual(f.calls,['stock','renew','open:order']);
});
test('cancel expires the provider session before closing the unpaid order',async()=>{
  const f=fixture();assert.deepEqual(await f.run('cancel'),{state:'cancelled'});assert.deepEqual(f.calls,['expire','cancel']);
});
test('payment completing during cancellation prevents local cancellation',async()=>{
  const f=fixture();f.context.stripe.checkout.sessions.expire=async()=>{throw Error('no longer open');};
  assert.deepEqual(await f.run('cancel'),{state:'processing'});assert.deepEqual(f.calls,[]);
});
test('async payment, unknown session and paid orders cannot start another checkout or be cancelled',async()=>{
  const f=fixture();f.context.session.status='complete';
  for(const action of ['resume','cancel'])assert.equal((await f.run(action)).state,'processing');
  f.context.session=null;f.context.order.checkout_session_requested=true;
  assert.equal((await f.run('cancel')).state,'uncertain');
  f.context.order.stripe_payment_intent='pi_in_progress';assert.equal((await f.run('cancel')).state,'processing');
  f.context.order.payment_status='paid';assert.equal((await f.run('resume')).state,'finished');
  assert.deepEqual(f.calls,[]);
});
test('an explicit delayed payment failure can be retried, an unrelated session cannot',()=>{
  const f=fixture(),s=f.context.session,o=f.context.order;
  o.payment_status='failed';s.status='complete';s.payment_intent={status:'requires_payment_method'};
  assert.equal(unpaidState(o,s),'expired');
  s.metadata.order_id='other';assert.throws(()=>unpaidState(o,s),/verified/);
});
test('unavailable garments still allow cancellation',async()=>{
  const f=fixture({verifySelection:async()=>{throw Error('not offered');}});
  await assert.rejects(f.run('resume'),/not offered/);assert.deepEqual(f.calls,[]);
  assert.equal((await f.run('cancel')).state,'cancelled');
});

function interrupted(hours){
  const f=fixture(),{order,store,stripe,session}=f.context;
  const then=new Date(Date.now()-hours*3600000).toISOString();
  Object.assign(order,{stripe_session_id:null,checkout_session_requested:true,created_at:then,checkout_requested_at:then});
  const empty=async()=>({has_more:false,data:[]});
  stripe.checkout.sessions.list=empty;
  stripe.paymentIntents={list:empty};
  f.context.session=null;
  const review=decision=>reviewMissingCheckout(store,stripe,order,'owner',decision);
  return {...f,order,store,stripe,session,inspect:()=>inspectCheckout(store,stripe,order),review};
}
test('an interrupted recent attempt may replay its original key only after inspection, never release on a timeout',async()=>{
  const f=interrupted(1);
  assert.equal((await f.run('status')).state,'uncertain');
  assert.equal(await f.inspect(),null);
  assert.equal((await f.run('cancel')).state,'retryable');assert.deepEqual(f.calls,[]);
  assert.equal((await f.review()).state,'waiting');
  assert.equal((await f.run('resume')).state,'checkout');assert.deepEqual(f.calls,['stock','open:order']);
  const busy=interrupted(1);busy.order.checkout_lease_until=new Date(Date.now()+60000).toISOString();
  await busy.inspect();assert.equal((await busy.run('resume')).state,'uncertain');
});
test('partial histories, failed provider calls, mismatches and pending intents never prove absence',async()=>{
  for(const response of [{has_more:true,data:[]},{has_more:true,data:[{id:'repeating'}]},{data:[]},{has_more:false,data:[{client_reference_id:'order'}]},null]){
    const f=interrupted(96);
    f.stripe.checkout.sessions.list=async()=>{if(!response)throw Error();return response;};
    await assert.rejects(f.inspect(),{status:503});
    assert.equal((await f.review({confirmed:true})).state,'changed');
    assert.deepEqual(f.calls,[]);
  }
  const f=interrupted(48);
  f.stripe.paymentIntents.list=async()=>({has_more:false,data:[{metadata:{order_id:f.order.id}}]});
  await f.inspect();assert.equal((await f.review()).state,'processing');assert.deepEqual(f.calls,[]);
});
test('a verified session beyond the first five pages repairs the original order, including on a signed callback',async()=>{
  const f=interrupted(96),writes=[];
  let page=0;
  f.stripe.checkout.sessions.list=async q=>{
    if(page)assert.equal(q.starting_after,String(page));
    page++;return page<7?{has_more:true,data:[{id:String(page)}]}:{has_more:false,data:[f.session]};
  };
  f.stripe.checkout.sessions.retrieve=async()=>f.session;
  f.store.from=()=>({update(v){writes.push(v);return this;},eq(){return this;},is(){return this;},select(){return this;},maybeSingle(){return {data:{id:f.order.id}};}});
  assert.equal(await f.inspect(),f.session);assert.equal(f.order.stripe_session_id,f.session.id);
  const callback={...f.order,stripe_session_id:null};
  await assert.rejects(attachVerifiedSession(f.store,{...callback,checkout_generation:1},f.session));
  await attachVerifiedSession(f.store,callback,f.session);
  assert.equal(writes.length,2);assert.equal(callback.stripe_session_id,f.session.id);
});
test('old absence requires owner confirmation for the exact generation and a fresh intent check',async()=>{
  const f=interrupted(49);
  await f.inspect();assert.equal((await f.run('resume')).state,'uncertain');
  const result=await f.review();assert.equal(result.state,'verify');
  await assert.rejects(f.review({...result,confirmed:false}),{status:409});
  await assert.rejects(f.review({...result,generation:1,confirmed:true}),{status:409});
  f.store.rpc=async(name,args)=>{assert.equal(name,'release_missing_checkout');assert.equal(args.p_owner,'owner');return {data:true};};
  assert.equal((await f.review({...result,confirmed:true})).state,'released');
});
