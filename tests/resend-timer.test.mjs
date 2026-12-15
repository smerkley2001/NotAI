import test from 'node:test';
import assert from 'node:assert/strict';
import {setupSignin} from '../src/email-signin.js';

test('a failed verification spanning the cooldown does not leave resend disabled',async t=>{
  const fields=new Map(),forms={};
  function element(id){
    if(!fields.has(id))fields.set(id,{hidden:false,disabled:false,textContent:'',value:'',focus(){},select(){},querySelector:()=>element(id+'-submit')});
    return fields.get(id);
  }
  const original=globalThis.document;
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  globalThis.document={getElementById:element,querySelector:element};
  let tick,finish,clock=0;
  t.mock.method(globalThis,'setInterval',cb=>{tick=cb;return 1;});
  t.mock.method(globalThis,'clearInterval',()=>{tick=null;});
  t.mock.method(Date,'now',()=>clock);
  t.mock.method(globalThis,'fetch',async()=>({ok:true}));
  const client={auth:{verifyOtp:()=>new Promise(res=>{finish=res;})}};
  setupSignin({client,bind:(id,handler)=>{forms[id]=handler;},message:()=>{},purchase:true});
  element('email-input').value='shopper@example.invalid';
  await forms['signin-form']({});
  clock=59000;tick();
  const pending=forms['code-form']({get:()=>'999999'});
  clock=61000;tick();
  assert.ok(element('send-again').disabled);
  finish({error:{message:'Code expired'}});
  await assert.rejects(pending,/verify that code/);
  assert.equal(element('send-again').disabled,false);
  assert.equal(tick,null);
});
