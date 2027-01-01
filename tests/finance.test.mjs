import test from 'node:test';import assert from 'node:assert/strict';import {dateValid,financeEntry,financeQuery,financeReview} from '../lib/finance.js';import {safeNext} from '../src/profile.js';
const id='00000000-0000-4000-8000-000000000101';
test('finance rejects malformed dates, fractional cents and invalid cost ownership',()=>{assert.equal(dateValid('2026-02-30'),false);assert.equal(dateValid('2026-13-01'),false);assert.equal(dateValid('2026-10-03'),true);const b={request_key:id,order_id:null,category:'opex_software',basis:'actual',amount_minor:1234,occurred_on:'2026-10-03',note:'Hosting',provider:'Vercel',reference:''};assert.equal(financeEntry(b).amount_minor,1234);for(const change of [{amount_minor:12.5},{amount_minor:0},{category:'cogs_product'},{basis:'guessed'},{note:''},{order_id:id}])assert.throws(()=>financeEntry({...b,...change}),e=>e.status===400);assert.equal(financeEntry({...b,amount_minor:-100}).amount_minor,-100);assert.throws(()=>financeQuery({from:'2026-10-04',to:'2026-10-03'}));assert.throws(()=>financeQuery({from:'2026-10-01',to:'2026-10-03',offset:'1.5'}));assert.equal(financeQuery({from:'2026-10-01',to:'2026-10-03',order:id}).p_order,id);});
test('finance review/reversal and login destinations are constrained',()=>{assert.throws(()=>financeReview({order_id:id,cogs_complete:true,fees_complete:true,refund_tax_minor:-1}));assert.equal(financeEntry({request_key:id,reverses_id:id,note:'Correction'}).reverses_id,id);assert.equal(safeNext('/finance-entry.html?order='+id),'/finance-entry.html?order='+id);assert.equal(safeNext('/finance-entry.html?order=https://evil.example'),'/account.html');});

test('finance reviews require the snapshot that populated the form',()=>{
 const form={order_id:id,cogs_complete:true,fees_complete:false,refund_tax_minor:20};
 assert.throws(()=>financeReview(form),{status:409});
 assert.throws(()=>financeReview({...form,review_version:'1'}),{status:409});
 assert.equal(financeReview({...form,review_version:'200:2:8'}).p_version,'200:2:8');
});
