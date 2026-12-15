import test from 'node:test';import assert from 'node:assert/strict';import {validateSettings,validateVariant,readiness,ready,owner,orderAccess} from '../lib/shop.js';import {executionGate,gate} from '../lib/server.js';
test('shop rejects invalid prices, sizes and unsafe settings',()=>{const v={sku:'TEE_BLACK_M',product_name:'Cotton shirt',color_key:'black',size_key:'M',price_minor:2799,active:false,fulfillment_provider:'Manual',provider_variant_id:''};assert.equal(validateVariant(v).currency,'USD');for(const change of [{price_minor:-1},{price_minor:2799.5},{color_key:'orange'},{active:'true'},{sku:'<script>'}])assert.throws(()=>validateVariant({...v,...change}));assert.throws(()=>validateSettings({ordering_open:'true',shipping_minor:599,fulfillment_note:''}));assert.equal(validateSettings({ordering_open:false,shipping_minor:0,fulfillment_note:'Ships manually'}).shipping_minor,0);});
test('closed ordering does not block processing existing payments, preview remains isolated',()=>{const old={...process.env};try{delete process.env.VERCEL_ENV;delete process.env.NOTAI_CHECKOUT_ENABLED;assert.doesNotThrow(executionGate);assert.throws(gate);process.env.VERCEL_ENV='preview';assert.throws(executionGate);assert.equal(ready({database:true,stripe:true,webhook:false,enabled:true,mode:'test'}),false);process.env.STRIPE_SECRET_KEY='rk_test_example';assert.equal(readiness().mode,'test');}finally{for(const k of Object.keys(process.env))if(!(k in old))delete process.env[k];Object.assign(process.env,old);}});
test('owner API denies unauthenticated and authenticated non-owners',async()=>{await assert.rejects(owner({headers:{}}),e=>e.status===401);const prior=global.fetch;try{global.fetch=async(url)=>new Response(JSON.stringify(String(url).includes('/auth/v1/user')?{id:'00000000-0000-4000-8000-000000000099',is_anonymous:false}:null),{status:200,headers:{'Content-Type':'application/json'}});await assert.rejects(owner({headers:{authorization:'Bearer fake'}}),e=>e.status===403);}finally{global.fetch=prior;}});

test('print file download and retry deny access before storage for non-owners',async()=>{const {default:fulfillment}=await import('../api/fulfillment.js');function response(){return {statusCode:200,setHeader(){},status(n){this.statusCode=n;return this;},json(v){this.body=v;return this;},end(){return this;}};}for(const method of ['GET','POST']){const r=response();await fulfillment({method,headers:{},query:{order:'00000000-0000-4000-8000-000000000001'},body:{action:'prepare_print_files',order_id:'00000000-0000-4000-8000-000000000001'}},r);assert.equal(r.statusCode,401);}});

test('live owner pilot is private even if the public shop switch is on',async()=>{
  const id='10000000-0000-4000-8000-000000000099';
  const r={database:true,stripe:true,webhook:true,enabled:true,mode:'live',owner_pilot:true};
  const req={headers:{authorization:'Bearer fixture'}},prior=global.fetch;
  try{
    assert.equal(await orderAccess({headers:{}},{ordering_open:true},r),'closed');
    global.fetch=async(url)=>new Response(JSON.stringify(String(url).includes('/auth/v1/user')?{id,is_anonymous:false}:null),{status:200,headers:{'Content-Type':'application/json'}});
    assert.equal(await orderAccess(req,{ordering_open:true},r),'closed');
    global.fetch=async()=>new Response(JSON.stringify({auth_user_id:id}),{status:200,headers:{'Content-Type':'application/json'}});
    assert.equal(await orderAccess(req,{ordering_open:false},r,{id}),'owner');
    assert.equal(await orderAccess(req,{ordering_open:true},{...r,enabled:false},{id}),'closed');
    assert.equal(await orderAccess({headers:{}},{ordering_open:false},{...r,owner_pilot:false}),'closed');
    assert.equal(await orderAccess({headers:{}},{ordering_open:true},{...r,owner_pilot:false}),'public');
  }finally{global.fetch=prior;}
});

test('only mapped Printful products may be activated, while retired records stay editable',()=>{
  const row={sku:'TEE_M',product_name:'Cotton shirt',color_key:'black',size_key:'M',price_minor:2799,active:true,fulfillment_provider:'Printful',provider_variant_id:'123'};
  assert.equal(validateVariant(row).active,true);
  for(const change of [{fulfillment_provider:'Manual'},{fulfillment_provider:'printful'},{provider_variant_id:''},{provider_variant_id:'10e2'},{provider_variant_id:'0'}]){
    assert.throws(()=>validateVariant({...row,...change}),{status:422});
    assert.equal(validateVariant({...row,...change,active:false}).active,false);
  }
});
