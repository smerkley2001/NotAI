import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {answerRequest,buyerHelp,checkCancellationRequests,openRequests} from '../lib/order-help.js';

test('order review stays with the buyer, tolerates retries and separates owner replies from cancellation or refunds',async()=>{
  const account=randomUUID(),profile=randomUUID(),order=randomUUID(),owner=randomUUID();
  const history=[];
  let stage='unfulfilled',approved=false;
  const store=createClient('https://shop.example.invalid','fixture',{auth:{persistSession:false},global:{fetch:async(url,init)=>{
    const {pathname,searchParams:q}=new URL(url);
    const eq=(k,v)=>q.get(k)==='eq.'+v;
    if(pathname.endsWith('/profiles'))return Response.json(eq('auth_user_id',account)&&q.get('archived_at')==='is.null'?[{id:profile}]:[]);
    if(pathname.endsWith('/orders')){
      assert.equal(init.method,'GET');
      return Response.json(eq('id',order)&&eq('user_id',profile)?[{payment_status:'paid',fulfillment_status:stage,
        printful_submissions:approved?{approved_at:new Date().toISOString()}:null}]:[]);
    }
    assert.ok(pathname.endsWith('/order_events'));
    if(init.method==='POST'){
      const row=JSON.parse(init.body);
      assert.equal(row.actor_id,profile);assert.equal(row.order_id,order);
      row.id=row.id.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
      if(history.some(x=>x.id===row.id))return Response.json({code:'23505'},{status:409});
      history.unshift({...row,orders:{order_number:42}});return new Response(null,{status:201});
    }
    let filtered=history.filter(row=>['order_id','id','actor_id','event_type'].every(key=>
      !q.has(key)||q.get(key).startsWith('in.')||eq(key,row[key])));
    if(q.has('details->>reason'))filtered=filtered.filter(r=>eq('details->>reason',r.details.reason));
    if(init.method==='PATCH'){
      if(!filtered.length)return Response.json([]);
      Object.assign(filtered[0],JSON.parse(init.body));return Response.json({id:filtered[0].id});
    }
    return Response.json(filtered);
  }}});
  const body={reason:'cancel',message:'Please stop my order'};
  const read=(b)=>buyerHelp(store,account,order,b);
  await assert.rejects(buyerHelp(store,randomUUID(),order,body),e=>e.status===404);
  await assert.rejects(buyerHelp(store,account,randomUUID(),body),e=>e.status===404);
  await assert.rejects(read({...body,reason:'damaged'}),e=>e.status===409);
  approved=true;await assert.rejects(read(body),e=>e.status===409);approved=false;
  assert.equal(history.length,0);
  await Promise.all([read(body),read(body)]);await read(body);
  assert.equal(history.length,1);
  await assert.rejects(checkCancellationRequests(store,order),e=>e.status===409);
  const [item]=await openRequests(store);assert.equal(item.order_number,42);
  const answer={order_id:order,request_id:item.id,reply:'Reviewed by the shop.'};
  await assert.rejects(answerRequest(store,owner,{...answer,order_id:randomUUID()}),e=>e.status===409);
  await answerRequest(store,owner,answer);await checkCancellationRequests(store,order);
  await assert.rejects(answerRequest(store,owner,answer),e=>e.status===409);
  assert.deepEqual(await openRequests(store),[]);
  const receipt=await read();
  assert.equal(receipt.requests[0].reply,answer.reply);assert.ok(!JSON.stringify(receipt).includes(owner));
  await assert.rejects(read(body),e=>e.status===409);
  stage='shipped';await assert.rejects(read({...body,previous:item.id}),e=>e.status===409);
  await read({reason:'damaged',message:'Torn',previous:item.id});assert.equal(history.length,2);
});
