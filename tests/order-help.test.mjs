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
      if(q.get('select')==='fulfillment_status')return Response.json(eq('id',order)?[{fulfillment_status:stage}]:[]);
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
  const {requests:[item]}=await openRequests(store);assert.equal(item.order_number,42);
  const answer={order_id:order,request_id:item.id,reply:'Reviewed by the shop.'};
  await assert.rejects(answerRequest(store,owner,{...answer,order_id:randomUUID()}),e=>e.status===409);
  await assert.rejects(answerRequest(store,owner,answer),e=>e.status===400);
  await assert.rejects(answerRequest(store,owner,{...answer,decision:'cancelled'}),e=>e.status===409);
  await assert.rejects(checkCancellationRequests(store,order),e=>e.status===409);
  answer.decision='declined';
  await answerRequest(store,owner,answer);await checkCancellationRequests(store,order);
  await assert.rejects(answerRequest(store,owner,answer),e=>e.status===409);
  assert.deepEqual((await openRequests(store)).requests,[]);
  const receipt=await read();
  assert.equal(receipt.requests[0].reply,answer.reply);assert.ok(!JSON.stringify(receipt).includes(owner));
  await assert.rejects(read(body),e=>e.status===409);
  stage='shipped';await assert.rejects(read({...body,previous:item.id}),e=>e.status===409);
  await read({reason:'damaged',message:'Torn',previous:item.id});assert.equal(history.length,2);
  stage='unfulfilled';
  const both=await read({...body,previous:history[0].id});
  assert.equal(both.requests.filter(x=>!x.reply).length,2);
  await answerRequest(store,owner,{order_id:order,request_id:history[1].id,reply:'Checking.'});
  await assert.rejects(checkCancellationRequests(store,order),e=>e.status===409);
  const pending=(await read()).requests[0],cursor=(await read()).previous;
  assert.equal(pending.reason,'cancel');
  assert.equal(cursor,pending.id);
  const followUp={reason:'delivery',message:'Can I change the address?',previous:cursor};
  await Promise.all([read(followUp),read(followUp)]);
  assert.equal(history.length,4);
  await answerRequest(store,owner,{order_id:order,request_id:history[0].id,reply:'Please contact the shop.'});
  const newer=await read();
  assert.equal(newer.requests[0].id,pending.id);
  assert.equal(newer.previous,history[0].id);
  await assert.rejects(read(followUp),e=>e.status===409);
  const next={...followUp,previous:newer.previous,message:'What about my package?'};
  await read(next);
  assert.equal(history.length,5);
  await answerRequest(store,owner,{order_id:order,request_id:history[0].id,reply:'We will check.'});
  await assert.rejects(checkCancellationRequests(store,order),e=>e.status===409);
  stage='cancelled';
  await answerRequest(store,owner,{...answer,request_id:pending.id,decision:'cancelled'});
  assert.equal((await read()).requests.find(row=>row.id===pending.id).decision,'cancelled');
});

test('the desk counts and reaches requests beyond 50, and backs up when the last page clears',async()=>{
  const store=createClient('https://shop.example.invalid','fixture',{global:{fetch:async(url,init)=>{
    const q=new URL(url).searchParams;
    assert.equal(q.get('limit'),'25');
    assert.match(q.get('order'),/^created_at.asc,id.asc/);
    const offset=Number(q.get('offset'));
    const items=Array.from({length:Math.min(25,Math.max(0,51-offset))},(_,n)=>({id:offset+n,details:{},orders:{order_number:offset+n+1}}));
    return Response.json(items,{headers:{'content-range':offset+'-50/51'}});
  }}});
  const result=await openRequests(store,4);
  assert.equal(result.requestPage.page,3);
  assert.equal(result.requestPage.total,51);
  assert.equal(result.requests[0].order_number,51);
});
