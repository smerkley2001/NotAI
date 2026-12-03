import test from 'node:test';
import assert from 'node:assert/strict';
import {isDisputeEvent,recordDispute,paymentClearOfDisputes} from '../lib/disputes.js';

test('dispute events use current Stripe evidence, separate settlement currencies and verify the order',async()=>{
  const calls=[];
  const d={id:'dp_test',payment_intent:'pi_test',status:'needs_response',amount:3300,currency:'usd',
    balance_transactions:[{net:-4800,currency:'usd'}],evidence_details:{due_by:1900000000}};
  const payments={disputes:{retrieve:async id=>{assert.equal(id,d.id);return d;}}};
  const store={from:()=>({select:()=>({eq:(key,value)=>{
    assert.equal(key,'stripe_payment_intent');assert.equal(value,d.payment_intent);
    return {maybeSingle:async()=>({data:{id:'order'}})};
  }})}),rpc:async(name,args)=>{assert.equal(name,'record_order_dispute');calls.push(args);return {};}};
  const event={type:'charge.dispute.created',created:1700000000,data:{object:{id:d.id,status:'won'}}};
  assert.equal(isDisputeEvent(event.type),true);
  assert.equal(isDisputeEvent('charge.succeeded'),false);
  await recordDispute(store,payments,event);
  assert.equal(calls[0].p_status,'needs_response');assert.equal(calls[0].p_net,-4800);
  assert.equal(calls[0].p_due,new Date(1900000000000).toISOString());
  d.balance_transactions[0].currency='cad';
  await recordDispute(store,payments,event);assert.equal(calls[1].p_net,null);
  const charge={id:'ch_test',disputed:true};
  assert.equal(await paymentClearOfDisputes({disputes:{list:async()=>({data:[{status:'won'}]})}},charge),true);
  assert.equal(await paymentClearOfDisputes({disputes:{list:async()=>({data:[{status:'under_review'}]})}},charge),false);
});
