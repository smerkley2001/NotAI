import test from 'node:test';
import assert from 'node:assert/strict';
import {requestCode} from '../api/signin-code.js';
const env={VERCEL_ENV:'production',RESEND_API_KEY:'test',CRON_SECRET:'test',SUPABASE_SERVICE_ROLE_KEY:'test'};
const email='lee@example.invalid',code='00012345';
const req={headers:{origin:'https://www.notaijusti.com','content-type':'application/json'},body:{email}};
test('sign-in sends only a Supabase code to the verified destination, with no links, profile or campaign data',async()=>{
  const budgets=[],messages=[];
  const store={
    async rpc(name,args){assert.equal(name,'reserve_signin_code');budgets.push(...Object.values(args));return {data:'allow'};},
    auth:{admin:{async generateLink(args){
      assert.deepEqual(args,{type:'magiclink',email});
      return {data:{user:{email},properties:{email_otp:code,action_link:'private-url'}}};
    }}}
  };
  const result=await requestCode({...req,body:{email:' Lee@Example.invalid ',next:'do-not-send'}},env,()=>store,async msg=>messages.push(msg));
  assert.equal(result,undefined);assert.equal(messages.length,1);
  assert.equal(budgets.length,4);assert.ok(budgets.every(b=>/^[a-f0-9]{64}$/.test(b)));
  assert.deepEqual(messages[0].to,[email]);assert.ok(messages[0].text.includes(code));
  assert.doesNotMatch(JSON.stringify(messages),/private-url|do-not-send/);
  assert.ok(!messages[0].subject.includes(code));
});
test('preview, invalid address, throttling and unconfirmed destination cannot deliver codes',async()=>{
  let deliveries=0;
  const send=async()=>{deliveries++;};
  const stop=()=>assert.fail('unexpected database connection');
  await assert.rejects(requestCode(req,{...env,VERCEL_ENV:'preview'},stop,send),e=>e.status===503);
  await assert.rejects(requestCode({...req,headers:{}},env,stop,send),e=>e.status===403);
  await assert.rejects(requestCode({...req,body:{email:email+'\nother'}},env,stop,send),e=>e.status===400);
  await assert.rejects(requestCode(req,env,()=>({rpc:async()=>({data:'blocked'})}),send),e=>e.status===429);
  await assert.rejects(requestCode(req,env,()=>({rpc:async()=>({data:'password'})}),send),e=>e.status===428);
  await assert.rejects(requestCode(req,env,()=>({rpc:async()=>({error:{code:'unavailable'}})}),send),e=>e.status===503);
  const mismatch={rpc:async()=>({data:'allow'}),auth:{admin:{generateLink:async()=>({data:{user:{email:'unexpected@example.invalid'},properties:{email_otp:code}}})}}};
  await assert.rejects(requestCode(req,env,()=>mismatch,send),e=>e.status===503);
  assert.equal(deliveries,0);
});
