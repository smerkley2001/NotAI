import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {imageBlob,previewFields} from '../lib/preview-images.js';import handler from '../api/generate-preview.js';
const png='data:image/png;base64,'+(await readFile('shirt-charcoal-front.png')).toString('base64');const body={baseImageDataUrl:png,personalPhotoDataUrl:png,photoConsent:true,artworkDataUrl:png,shirtColor:'black',font:'Arial',accent:'#22b8ff',symbol:'⚽',line1:'Human',line2:'Soccer'};
function response(){return {headers:{},code:0,setHeader(k,v){this.headers[k]=v;},status(v){this.code=v;return this;},json(v){this.body=v;return this;}};}
test('image parser rejects wrong signatures, unsafe formats and oversized photos',()=>{assert.throws(()=>imageBlob('data:image/jpeg;base64,'+Buffer.from('not a jpeg').toString('base64')));assert.throws(()=>imageBlob('data:image/svg+xml;base64,AAAA'));assert.throws(()=>imageBlob(png,10));assert.equal(imageBlob(png).type,'image/png');assert.throws(()=>previewFields({...body,photoConsent:false}));});
test('personal generation requires verified auth and consent, reserves before provider and records only completion',async()=>{const previous=globalThis.fetch;const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='test-key';let calls=[],paused=true;globalThis.fetch=async(input,init={})=>{const url=String(input);calls.push(url);if(url.includes('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-000000000081',is_anonymous:false});if(paused&&url.includes('/rpc/reserve_image'))return Response.json({code:'PT429'},{status:429});if(url.includes('/rpc/'))return Response.json(null);if(url.includes('api.openai.com')){assert.equal(init.body.get('quality'),'medium');assert.equal(init.body.getAll('image[]').length,2);assert.match(init.body.get('prompt'),/Preserve the same face/);return Response.json({data:[{b64_json:'aGVsbG8='}]});}throw new Error('Unexpected request');};try{let r=response();await handler({method:'POST',headers:{},body},r);assert.equal(r.code,401);assert.equal(calls.length,0);r=response();await handler({method:'POST',headers:{authorization:'Bearer test-token'},body:{...body,photoConsent:false}},r);assert.equal(r.code,400);assert.equal(calls.some(x=>x.includes('api.openai.com')),false);calls=[];r=response();await handler({method:'POST',headers:{authorization:'Bearer test-token'},body},r);assert.equal(r.code,429);assert.equal(r.body.reason,'daily_limit');assert.ok(!calls.some(url=>url.includes('api.openai.com')));paused=false;calls=[];r=response();await handler({method:'POST',headers:{authorization:'Bearer test-token'},body},r);assert.equal(r.code,200);assert.match(r.body.image,/^data:image\/png;base64/);assert.ok(calls.findIndex(x=>x.includes('reserve_image'))<calls.findIndex(x=>x.includes('api.openai.com')));assert.ok(calls.some(x=>x.includes('finish_image')));assert.equal(r.headers['Cache-Control'],'no-store');}finally{globalThis.fetch=previous;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}});

test('uploaded photos must decode, stay in pixel bounds and leave metadata behind',async()=>{
 const data=Buffer.from(png.split(',')[1],'base64');
 const url=bytes=>'data:image/png;base64,'+bytes.toString('base64');
 const broken=Buffer.from(data);broken[Math.floor(broken.length/2)]^=1;
 assert.throws(()=>imageBlob(url(broken)));
 const large=Buffer.from(data);large.writeUInt32BE(50000,16);
 assert.throws(()=>imageBlob(url(large)),e=>e.status===413);
 const marker=Buffer.from('private-photo-location');
 const meta=Buffer.alloc(marker.length+12);meta.writeUInt32BE(marker.length);meta.write('tEXt',4);marker.copy(meta,8);
 const {crc32}=await import('node:zlib');
 meta.writeUInt32BE(crc32(meta.subarray(4,-4)),meta.length-4);
 const cleaned=Buffer.from(await imageBlob(url(Buffer.concat([data.subarray(0,33),meta,data.subarray(33)]))).arrayBuffer());
 assert.ok(!cleaned.includes(marker));assert.equal(cleaned.readUInt32BE(16),data.readUInt32BE(16));
 assert.throws(()=>imageBlob(url(Buffer.concat([data,marker]))));
});
