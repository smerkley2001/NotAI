import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchOwnerOrderEmails,ownerOrderMessage} from '../lib/owner-order-email.js';
import {safeNext} from '../src/profile.js';

const order='00000000-0000-4000-8000-000000000123';
const job={id:'notice-1',lease:'lease-a',order_id:order,order_number:'123',total_minor:3398,currency:'USD',quantity:2,email:'owner@example.invalid'};
const env={VERCEL_ENV:'production',RESEND_API_KEY:'test-only'};
function storeFor(jobs){
  const updates=[];
  return {
    updates,rpc:async(name)=>{assert.equal(name,'claim_owner_order_emails');return {data:jobs};},
    from(table){
      assert.equal(table,'owner_order_emails');
      return {update(changes){
        updates.push(changes);
        return {eq(){return this;},select(){return this;},maybeSingle:async()=>({data:{id:job.id}})};
      }};
    }
  };
}
test('paid order email links directly through sign-in and has a private recipient',()=>{
  const message=ownerOrderMessage(job),link='/fulfillment.html?payment=all&production=all#'+order;
  assert.equal(message.subject,'New paid order #123');assert.deepEqual(message.to,[job.email]);
  assert.ok(message.text.includes('2 shirts · $33.98 paid'));
  assert.ok(message.text.includes('https://www.notaijusti.com'+link));assert.equal(safeNext(link),link);
  assert.equal(safeNext(link+'&next=https://outside.example'),'/account.html');
  assert.ok(ownerOrderMessage({...job,quantity:1}).text.includes('1 shirt · '));
});
test('owner delivery retries the exact same message and key after an ambiguous provider response',async()=>{
  const store=storeFor([job]),requests=[];
  async function send(message,key){requests.push({message,key});if(requests.length===1)throw Error('network timeout');return 'receipt';}
  assert.deepEqual(await dispatchOwnerOrderEmails(store,null,{env,send}),{sent:0,failed:1});
  assert.equal(store.updates.at(-1).state,'pending');
  const stored=store.updates[0];
  const second=storeFor([{...job,lease:'lease-b',message:stored.message,first_attempt:stored.first_attempt}]);
  assert.deepEqual(await dispatchOwnerOrderEmails(second,null,{env,send}),{sent:1,failed:0});
  assert.deepEqual(requests[0],requests[1]);assert.equal(requests[0].key,'owner-paid-order/notice-1');
  assert.equal(second.updates.at(-1).provider_id,'receipt');
  const changed=storeFor([{...job,email:'new@example.invalid',message:stored.message}]);
  assert.deepEqual(await dispatchOwnerOrderEmails(changed,null,{env,send}),{sent:0,failed:1});
  assert.equal(changed.updates.at(-1).state,'review');assert.equal(requests.length,2);
  assert.deepEqual(await dispatchOwnerOrderEmails(null,null,{env:{VERCEL_ENV:'preview'},send}),{sent:0,failed:0});
});
