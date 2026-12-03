import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverOrder,unpaidState} from '../lib/unpaid-order.js';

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
