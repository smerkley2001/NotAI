import test from 'node:test';
import assert from 'node:assert/strict';
import {orderAge,orderDateRanges} from '../src/order-filters.js';
import {orderFilters,ownerOrderPage} from '../lib/owner-order-page.js';

test('occasion sales links include exactly paid and partially refunded orders',async()=>{
  const rows=['paid','partially_refunded','pending','failed','refunded'].map((payment_status,index)=>({
    id:String(index),order_number:index+1,payment_status
  }));
  const result=await ownerOrderPage(database(rows),{payment:'sales'},'*');
  assert.deepEqual(result.orders.map(r=>r.payment_status),['partially_refunded','paid']);
  assert.equal(result.pagination.total,2);
});

function database(rows){
  return {from:()=>{
    let result=[...rows],head=false,single=false;
    const query={
      select(_fields,options){head=!!options?.head;return query;},
      eq(k,v){result=result.filter(r=>r[k]===v);return query;},
      gte(k,v){result=result.filter(r=>r[k]>=v);return query;},
      lt(k,v){result=result.filter(r=>r[k]<v);return query;},
      gt(k,v){result=result.filter(r=>r[k]>v);return query;},
      in(k,vs){result=result.filter(r=>vs.includes(r[k]));return query;},
      order(k,o){if(!o.referencedTable)result.sort((a,b)=>(a[k]-b[k])*(o.ascending?1:-1));return query;},
      range(a,b){result=result.slice(a,b+1);return query;},
      maybeSingle(){single=true;return query;},
      then(resolve){resolve({data:head?null:single?result[0]||null:result,count:head?result.length:null});}
    };
    return query;
  }};
}
const rows=Array.from({length:120},(_,i)=>({
  order_number:i+1,id:'20000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
  created_at:'2026-03-08T12:00:00Z',payment_status:i<100?'paid':'pending',
  fulfillment_status:i<80?'unfulfilled':i<90?'shipped':'delivered'
}));
test('pages cover the complete history and locate a linked order within a multi-page queue',async()=>{
  const store=database(rows);
  const last=await ownerOrderPage(store,{page:'999'},'id');
  assert.equal(last.pagination.page,5);assert.equal(last.orders.length,20);assert.equal(last.orders.at(-1).order_number,1);
  const linked=await ownerOrderPage(store,{focus:rows[73].id},'id',true);
  assert.equal(linked.pagination.page,3);assert.equal(linked.pagination.total,80);assert.ok(linked.orders.includes(rows[73]));
  const missing=await ownerOrderPage(store,{focus:rows[99].id},'id',true);assert.equal(missing.focus_missing,true);
});
test('payment, production and inclusive Central dates combine before counting and paging',async()=>{
  const f=orderFilters({from:'2026-03-08',to:'2026-03-08'});
  assert.equal(f.start,'2026-03-08T06:00:00.000Z');assert.equal(f.end,'2026-03-09T05:00:00.000Z');
  const fall=orderFilters({from:'2026-11-01',to:'2026-11-01'});
  assert.equal(fall.start,'2026-11-01T05:00:00.000Z');assert.equal(fall.end,'2026-11-02T06:00:00.000Z');
  const params={from:'2026-03-08',to:'2026-03-08',payment:'paid',production:'produced'};
  const mixed=[...rows, {...rows[82],created_at:f.end}, {...rows[85],fulfillment_status:'in_production'}];
  for(const desk of [true,false]){
    const results=await ownerOrderPage(database(mixed),params,'id',desk);
    assert.equal(results.pagination.total,20);
    assert.ok(results.orders.every(r=>r.payment_status==='paid'&&['shipped','delivered'].includes(r.fulfillment_status)));
  }
  for(const p of [{page:'0'},{payment:'x'},{production:'x'},{from:'2026-02-30'},{from:'2026-04-01',to:'2026-03-01'}])
    assert.throws(()=>orderFilters(p),e=>e.status===400);
});

test('exact number finds a later page even outside active filters in both order views',async()=>{
  for(const desk of [true,false]){
    const store=database(rows);
    const params={number:' Order #112 ',page:'4',payment:'paid',production:'open',from:'2026-08-01'};
    const result=await ownerOrderPage(store,params,'*',desk);
    assert.deepEqual(result.orders.map(r=>r.order_number),[112]);
    assert.equal(result.pagination.total,1);assert.equal(result.pagination.page,1);
    assert.equal((await ownerOrderPage(store,{number:'999'},'*',desk)).pagination.total,0);
  }
  assert.equal(orderFilters({number:'#15'}).number,15);
  for(const number of ['0','-1','1.2','3 4','##1','1e3','9007199254740992',['15'],null])
    assert.throws(()=>orderFilters({number}),e=>e.status===400);
});
test('Central shortcuts include today and respect midnight, leap days and DST',()=>{
  const ranges=orderDateRanges(new Date('2024-03-11T04:59:59Z'));
  assert.deepEqual(ranges.map(r=>[r.from,r.to]),[
    ['2024-03-10','2024-03-10'],['2024-03-09','2024-03-09'],
    ['2024-03-04','2024-03-10'],['2024-02-10','2024-03-10']
  ]);
  assert.equal(orderDateRanges(new Date('2024-03-11T05:00:00Z'))[0].from,'2024-03-11');
  assert.equal(orderDateRanges(new Date('2026-01-01T06:00:00Z'))[1].from,'2025-12-31');
});
test('only confirmed payment starts an open order clock, without exposing raw events',async()=>{
  const paid_at='2026-03-10T19:00:00Z',now=Date.parse(paid_at),hour=3600000;
  const payment={event_type:'paid',processing_status:'processed',processed_at:paid_at};
  const store=database([{...rows[0],payment_events:[
    {...payment,processed_at:'2026-03-11T19:00:00Z'},payment,
    {...payment,event_type:'expired',processed_at:'2026-03-07T09:00:00Z'},
    {...payment,processing_status:'failed',processed_at:'2026-03-08T19:00:00Z'}
  ]}]);
  const [order]=(await ownerOrderPage(store,{},'*')).orders;
  assert.equal(order.paid_at,paid_at);assert.ok(!Object.hasOwn(order,'payment_events'));
  assert.equal(orderAge(order,now+24*hour-1).attention,false);
  assert.equal(orderAge(order,now+24*hour).attention,true);
  assert.equal(orderAge(order,now+49*hour).age,'2d 1h');
  for(const fulfillment_status of ['partially_shipped','in_production']){
    const open={...order,fulfillment_status,payment_status:'partially_refunded'};
    assert.equal(orderAge(open,now+167*hour).attention,false);
    assert.equal(orderAge(open,now+168*hour).attention,true);
  }
  for(const patch of [{paid_at:null},{paid_at:'invalid'},{payment_status:'pending'},{payment_status:'refunded'},
    {fulfillment_status:'shipped'},{fulfillment_status:'delivered'},{fulfillment_status:'cancelled'}])
    assert.equal(orderAge({...order,...patch},now+hour),null);
  assert.equal(orderAge(order,now-1),null);
});
