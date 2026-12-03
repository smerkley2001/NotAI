import test from 'node:test';
import assert from 'node:assert/strict';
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
