import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {artwork} from '../src/proof.js';
import {backArtwork} from '../src/back-artwork.js';
import {unsupportedCharacters} from '../src/print-lettering.js';
import {shipmentMessage,dispatchShipments} from '../lib/shipment-email.js';
import {safeNext} from '../src/profile.js';
const d={line1:'I live in Illinois',line2:'W'.repeat(32),font_key:'modern',icon_key:'soccer',shirt_color:'black',accent_color:'#22b8ff'};
const sha=s=>createHash('sha256').update(s).digest('hex');
test('natural lettering and immutable legacy front/back',()=>{
  const transforms=[...artwork(d).matchAll(/translate\([^)]* (650|720)\) scale\(([^ ]+) ([^)]+)\)/g)];
  assert.equal(transforms.length,2);assert.equal(transforms[0][2],'1');assert.equal(transforms[0][3],'1');
  assert.ok(Number(transforms[1][2])<1);assert.equal(transforms[1][2],transforms[1][3]);
  assert.deepEqual(unsupportedCharacters('Hi 🥑','modern'),['🥑']);
  assert.equal(sha(artwork(d,{legacy:true})),'fa57b22de4d112e61f7938b9d50c8695848144a93d8ca8778444337f7716ae2f');
  assert.equal(sha(backArtwork(d,'a'.repeat(32),{shortAddress:false})),'4a0269879f44d19d891e26aa16e32904886bf0fa09ef958e5b309a28979dfac0');
  assert.equal(sha(backArtwork(d,'a'.repeat(32),{legacy:true})),'21be7a7351624167861a3a0e786ce8a0b4478f7ea1e0b19ab838a334285e8e06');
});
test('branded package emails carry safe, exact return links and a monitored reply address',async()=>{
  const id='00000000-0000-4000-8000-000000000123',url='/order.html?id='+id;
  const job={order_id:id,order_number:'123',email:'buyer@example.invalid',carrier:'UPS',tracking_number:'A & B',tracking_url:'javascript:void(0)'};
  const message=shipmentMessage(job,'contact@example.invalid');assert.equal(message.reply_to,'contact@example.invalid');assert.match(message.text,/ups.com\/track\?tracknum=A%20%26%20B/);
  assert.ok(message.html.includes('A &amp; B'));assert.ok(message.text.includes('https://www.notaijusti.com'+url));assert.equal(safeNext(url+'#shipments'),url+'#shipments');assert.equal(safeNext(url+'&next=https://example.com'),'/account.html');
  assert.ok(shipmentMessage({...job,carrier:'Local'},'contact@example.invalid').text.includes(url+'#shipments'));
  for(const env of [{VERCEL_ENV:'preview',RESEND_API_KEY:'test',NOTAI_SUPPORT_EMAIL:'contact@example.invalid'},{VERCEL_ENV:'production'}])assert.ok(['disabled','unconfigured'].includes((await dispatchShipments(null,null,{env})).state));
});
