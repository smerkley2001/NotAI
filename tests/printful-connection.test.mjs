import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyPrintful} from '../scripts/verify-printful.mjs';

const token='private_test_credential_for_unit_tests';
const env={PRINTFUL_TOKEN:token,PRINTFUL_STORE_ID:'19166916'};
const success={code:200,result:[{id:19166916,name:'Not AI, Just I.'}]};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});

test('verifies the intended store using a read-only authenticated request',async()=>{
  const result=await verifyPrintful({env,request:async(url,options)=>{
    assert.equal(url,'https://api.printful.com/stores');
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer '+token);
    assert.equal(options.redirect,'error');
    assert.ok(options.signal instanceof AbortSignal);
    return response(success);
  }});
  assert.deepEqual(result,{id:19166916,name:'Not AI, Just I.'});
  assert.ok(!JSON.stringify(result).includes(token));
});

test('invalid configuration does not send credentials to Printful',async()=>{
  for(const values of [{},{...env,PRINTFUL_TOKEN:'short'},{...env,PRINTFUL_TOKEN:token+'\n'},{...env,PRINTFUL_STORE_ID:'0'},{...env,PRINTFUL_STORE_ID:'bad'}]) {
    await assert.rejects(verifyPrintful({env:values,request:()=>{throw new Error('Request must not be sent');}}),/Set (the private PRINTFUL_TOKEN|PRINTFUL_STORE_ID)/);
  }
});

test('rejects the wrong store and access to multiple stores',async()=>{
  for(const stores of [[],[{id:123,name:'Other store'}],[success.result[0],{id:123,name:'Other store'}]]) {
    await assert.rejects(verifyPrintful({env,request:async()=>response({code:200,result:stores})}),/restricted to the configured Not AI store/);
  }
});

test('provider rejection cannot echo the private credential into errors',async()=>{
  for(const status of [401,403,429,500]) {
    await assert.rejects(verifyPrintful({env,request:async()=>response({error:token},status)}),error=>!error.message.includes(token)&&/Printful (rejected|is temporarily unavailable)/.test(error.message));
  }
});

test('network and malformed response errors do not expose provider details',async()=>{
  await assert.rejects(verifyPrintful({env,request:async()=>{throw new Error(token);}}),error=>!error.message.includes(token)&&/could not be reached/.test(error.message));
  await assert.rejects(verifyPrintful({env,request:async()=>new Response(token)}),error=>!error.message.includes(token)&&/unreadable response/.test(error.message));
  await assert.rejects(verifyPrintful({env,request:async()=>response({code:200,result:{token}})}),/unexpected store response/);
});

test('store names cannot leak a credential or inject control characters into logs',async()=>{
  for(const name of [token,'bad\nname','',null]) {
    await assert.rejects(verifyPrintful({env,request:async()=>response({code:200,result:[{id:19166916,name}]})}),/invalid store name/);
  }
});
