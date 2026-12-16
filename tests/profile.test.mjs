import test from 'node:test';
import assert from 'node:assert/strict';
import {draftStorageKey,draftOwner,scopeShirt,shirtState} from '../src/shirt-continuation.js';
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

test('switching between a personal draft and two invitations keeps each sign-in receipt scoped to its account',t=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 const saved=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');
 Object.defineProperty(globalThis,'sessionStorage',{value:storage,configurable:true});
 t.after(()=>{if(saved)Object.defineProperty(globalThis,'sessionStorage',saved);else delete globalThis.sessionStorage;});
 const a='/gift/'+'a'.repeat(32),b='/gift/'+'b'.repeat(32);
 const design={line1:'A real human',line2:'Made for me',font_key:'modern',icon_key:'soccer',shirt_color:'black',accent_color:'#22b8ff'};
 for(const gift of [null,a,b])storage.setItem(draftStorageKey(gift),JSON.stringify({name:'My shirt',design,preferred_style:12,preferred_size:'XL',review:!gift}));
 const state=shirtState(null,true,a);
 assert.equal(state.draft.size,'XL');assert.equal(state.draft.style,12);assert.equal(state.draft.review,undefined);
 scopeShirt(state,'first',a);
 assert.equal(shirtState(null,true).draft.review,true);
 assert.notEqual(shirtState(null,true,b).draft.key,state.draft.key);
 assert.equal(draftOwner(a),'first');
 assert.equal(shirtState('other',true,a),null);
 assert.equal(shirtState('first',true,a).draft.key,state.draft.key);
});

test('sign-in resumes only a complete, standalone repeat checkout',()=>{
 const id='00000000-0000-4000-8000-000000000123';
 const path='/checkout.html?revision='+id+'&style=438&size=2XL&reorder='+id;
 assert.equal(safeNext(path),path);
 for(const other of [path.replace('checkout','proof'),path.replace('&size=2XL',''),path.replace('&style=438',''),
   path+'&reorder='+id,path+'&gift='+'c'.repeat(32),path+'&quantity=5',path+'&replaces='+id,path+'x'])
   assert.equal(safeNext(other),'/account.html');
});
test('owner order views survive sign-in only with a valid bookmark',()=>{
 const id='80000000-0000-4000-8000-000000000042';
 for(const path of ['/owner-orders.html?number=43','/owner-orders.html?from=2026-02-01&to=2026-02-28&payment=sales&production=produced&page=2&occasion='+id,
   '/fulfillment.html?range=7d&payment=all&production=all#'+id,'/fulfillment.html#'+id])assert.equal(safeNext(path),path);
 for(const tail of ['number=0','payment=all&payment=paid','from=2026-02-30','from=2026-01-02&to=2026-01-01','occasion=no',
   'page=-2','range=forever','production=__proto__','next=//example.invalid','number=1%26next%3Dfoo','number=1#'+id]){
   assert.equal(safeNext('/owner-orders.html?'+tail),'/account.html');
 }
 assert.equal(safeNext('/fulfillment.html?payment=all#bad'),'/account.html');
});
