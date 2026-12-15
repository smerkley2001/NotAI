import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProfile,validatePassword,safeNext} from '../src/profile.js';
test('normalizes optional handle and keeps privacy explicit',()=>{
 assert.deepEqual(validateProfile({full_name:'  Steve  ',handle:'  Steve_M  ',network_visibility:'private'}),{full_name:'Steve',handle:'steve_m',network_visibility:'private'});
 assert.equal(validateProfile({full_name:'Steve',handle:'',network_visibility:'private'}).handle,null);
});
test('rejects invalid identity and privacy values',()=>{
 for(const change of [{full_name:' '},{handle:'a'},{handle:'<script>'},{network_visibility:'friends'}])assert.throws(()=>validateProfile({full_name:'Steve',handle:'steve',network_visibility:'private',...change}));
});
test('blocks external login redirect destinations',()=>{
 for(const path of ['https://evil.example','//evil.example','/\\evil.example','javascript:alert(1)'])assert.equal(safeNext(path),'/account.html');
 assert.equal(safeNext('/index.html'),'/index.html');
});
test('checks password length and confirmation',()=>{
 assert.throws(()=>validatePassword('short','short'));
 assert.throws(()=>validatePassword('long password','different password'));
 assert.equal(validatePassword('long password','long password'),'long password');
});

test('allows a gift return link with a fixed-format bearer token',()=>{assert.equal(safeNext('/gift/'+'a'.repeat(32)),'/gift/'+'a'.repeat(32));assert.equal(safeNext('/gift/../evil'),'/account.html');});

test('owner occasions returns to its editor after sign-in',()=>{assert.equal(safeNext('/owner-occasions.html'),'/owner-occasions.html');});

test('story invitation links retain the authorized order return fragment',()=>{const path='/order.html?id=00000000-0000-4000-8000-000000000123#share-your-story';assert.equal(safeNext(path),path);assert.equal(safeNext(path+'-other'),'/account.html');});

test('sign-in retains surprise orders, recipient edits and repriced checkouts without admitting mixed or duplicate destinations',()=>{
 const id='00000000-0000-4000-8000-000000000123',gift='a'.repeat(32);
 const checkout='/checkout.html?revision='+id+'&variant='+id;
 const replacement=checkout+'&quantity=10&style=438&credit=true&replaces='+id;
 for(const path of [replacement,replacement+'&gift='+gift,checkout+'&surprise=1','/proof.html?revision='+id+'&surprise=1','/index.html?surprise=1','/index.html?design='+id+'&surprise=1','/index.html?design='+id+'&gift='+gift]){
   assert.equal(safeNext(path),path);
 }
 for(const path of [replacement+'&replaces='+id,checkout+'&replaces=oops',checkout+'&surprise=true',checkout+'&surprise=1&gift='+gift,checkout+'&surprise=1&surprise=1',replacement.replace('checkout','proof'),'/index.html?gift='+gift+'&surprise=1',checkout+'&next=https://example.com']){
   assert.equal(safeNext(path),'/account.html');
 }
});
