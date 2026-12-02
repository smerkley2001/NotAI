import test from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import jsQR from 'jsqr';
import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {renderFront,renderBack,validatePrintableDesign,rendererVersion} from '../lib/print-renderer.js';
import {ensureOrderPrintFiles,downloadPrintFile} from '../lib/order-print-files.js';
const design={line1:'modest, but handsome',line2:'and a great soccer player',font_key:'modern',icon_key:'soccer',accent_color:'#22b8ff',shirt_color:'charcoal'};
const token='abcd1234abcd1234abcd1234abcd1234';
const digest=b=>createHash('sha256').update(b).digest('hex');

test('all five typefaces produce self-contained outlined artwork with safe text',()=>{
  const hashes=new Set();
  for(const font_key of ['modern','classic','tech-mono','friendly','clean']){
    const {svg,png}=renderFront({...design,font_key,line1:'CafÃ© & <human>',line2:'W'.repeat(32)});
    assert.doesNotMatch(svg.toString(),/<text\b|font-family|href=/);
    assert.match(svg.toString(),/&amp; &lt;human&gt;/);
    assert.ok(png.length>10000);hashes.add(digest(png));
    const decoded=PNG.sync.read(png);assert.equal(decoded.width,3000);assert.equal(decoded.height,3600);
    assert.equal(decoded.data[3],0);
    // No ink is clipped at the print canvas edges.
    for(let y=0;y<decoded.height;y++)for(const x of [0,decoded.width-1])assert.equal(decoded.data[(y*decoded.width+x)*4+3],0);
  }
  assert.equal(hashes.size,5);
});

test('print PNG has explicit 300 DPI and sRGB metadata',()=>{
  const {png}=renderFront(design);const chunks={};
  for(let i=8;i<png.length;){const n=png.readUInt32BE(i),name=png.toString('ascii',i+4,i+8);chunks[name]=png.subarray(i+8,i+8+n);i+=n+12;}
  assert.equal(chunks.pHYs.readUInt32BE(0),11811);assert.equal(chunks.pHYs.readUInt32BE(4),11811);assert.equal(chunks.pHYs[8],1);assert.equal(chunks.sRGB[0],0);
});

test('finished back prints decode to the right unique shirt for dark and white fabric',()=>{
  const hashes=new Set();
  for(const [shirt_color,t,code] of [['black',token,'P7KM3T6B'],['white','1234abcd1234abcd1234abcd1234abcd','582Q7PYZ']]){
    const {svg,png}=renderBack({...design,shirt_color},t,rendererVersion,code);const decoded=PNG.sync.read(png);
    assert.doesNotMatch(svg.toString(),/<text\b|font-family/);
    const address='notaijusti.com/s/'+code.slice(0,4)+'-'+code.slice(4);
    assert.ok(svg.toString().includes(address));
    if(shirt_color==='black'){
      const replacement=renderBack({...design,shirt_color},t,rendererVersion,'JKLM4567');
      assert.notEqual(digest(png),digest(replacement.png),'The typed code must change the visible ink even with the same QR');
    }
    const qr=jsQR(new Uint8ClampedArray(decoded.data),decoded.width,decoded.height);
    assert.equal(qr?.data,'https://notaijusti.com/s/'+t);
    assert.equal(decoded.data[3],0);hashes.add(digest(png));
    const center=(1051*decoded.width+1500)*4;assert.deepEqual([...decoded.data.subarray(center,center+4)],[255,255,255,255]);
  }
  assert.equal(hashes.size,2);
  assert.throws(()=>renderBack(design,'../invalid'));
  assert.throws(()=>renderBack(design,token),/shirt code/);
  assert.throws(()=>renderBack(design,null),/shirt token/);
});

test('missing glyphs and control characters are rejected before payment; accented letters work',()=>{
  assert.doesNotThrow(()=>validatePrintableDesign({...design,line1:'CafÃ©, maÃ±ana & NoÃ«l'}));
  for(const line1 of ['hello\nworld','hello\u202eworld','ðŸ˜€','ä¸­æ–‡'])assert.throws(()=>validatePrintableDesign({...design,line1}),/cannot be printed/);
});

function fixture(){
  const state={job:'pending',attempts:0,manifest:[],objects:new Map(),uploads:0,failUpload:0,failCommit:false,paid:true};
  const items=[{id:'item',quantity:2,personalization_snapshot:{...design},product_snapshot:{color:'charcoal',size:'M'}}];
  const shirts=[{id:'shirt1',unit_number:1,qr_token:token,shirt_addresses:{code:'P7KM3T6B'}},{id:'shirt2',unit_number:2,qr_token:'1234abcd1234abcd1234abcd1234abcd',shirt_addresses:{code:'582Q7PYZ'}}];
  const client={
    rpc:async(name,args)=>{
      if(name==='claim_order_print_job'){
        if(!state.paid)return {data:{state:'ineligible'}};
        if(state.job==='ready')return {data:{state:'ready'}};
        if(state.job==='processing')return {data:{state:'busy'}};
        state.job='processing';state.attempts++;return {data:{state:'claimed',lease:'lease',renderer_version:rendererVersion}};
      }
      if(name==='complete_order_print_job'){
        if(state.failCommit){state.failCommit=false;return {error:new Error('commit failed')};}
        state.manifest=args.p_files;state.job='ready';return {data:null};
      }
      if(name==='fail_order_print_job'){state.job='failed';return {data:null};}
      throw new Error(name);
    },
    from(table){const q={select(){return q;},eq(){return q;},order(){return q;},then(ok,bad){return Promise.resolve({data:table==='order_items'?items:table==='shirts'?shirts:state.manifest}).then(ok,bad);}};return q;},
    storage:{from(){return {
      async upload(path,bytes,options){assert.equal(options.upsert,false);state.uploads++;if(state.uploads===state.failUpload)return {error:new Error('offline')};if(state.objects.has(path))return {error:new Error('duplicate')};state.objects.set(path,bytes);return {data:{path}};},
      async download(path){return state.objects.has(path)?{data:new Blob([state.objects.get(path)])}:{error:new Error('missing')};}
    };}}
  };
  const renderer={front:async d=>({svg:Buffer.from('front:'+d.line1),png:Buffer.from('front-png:'+d.line1)}),back:async(d,t,v,code)=>{assert.equal(v,rendererVersion);assert.equal(code,shirts.find(s=>s.qr_token===t).shirt_addresses.code);return {svg:Buffer.from('back:'+t+code),png:Buffer.from('back-png:'+t+code)};}};
  return {state,client,items,shirts,renderer};
}

test('each physical shirt gets both formats and sides; repeated notifications retain original files',async()=>{
  const f=fixture();const first=await ensureOrderPrintFiles(f.client,'order',f.renderer);
  assert.equal(first.files.length,8);assert.equal(f.state.objects.size,6);
  const paths=first.files.filter(x=>x.side==='back'&&x.format==='png').map(x=>x.storage_path);assert.notEqual(paths[0],paths[1]);
  f.items[0].personalization_snapshot.line1='Edited later';
  const second=await ensureOrderPrintFiles(f.client,'order',f.renderer);
  assert.deepEqual(first.files,second.files);assert.equal(f.state.attempts,1);assert.equal(f.state.uploads,6);
});

test('a partially uploaded job retries without replacing previous files',async()=>{
  const f=fixture();f.state.failUpload=4;
  await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));assert.equal(f.state.job,'failed');
  const first=[...f.state.objects];
  const result=await ensureOrderPrintFiles(f.client,'order',f.renderer);assert.equal(result.state,'ready');
  for(const [path,bytes] of first)assert.deepEqual(f.state.objects.get(path),bytes);
  assert.equal(f.state.objects.size,6);assert.equal(f.state.attempts,2);
});

test('lost manifest commit can retry using the already uploaded files',async()=>{
  const f=fixture();f.state.failCommit=true;
  await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));assert.equal(f.state.manifest.length,0);
  const first=[...f.state.objects];await ensureOrderPrintFiles(f.client,'order',f.renderer);
  assert.equal(f.state.manifest.length,8);assert.deepEqual([...f.state.objects],first);
});

test('active jobs, unpaid orders, incomplete unit lists and corrupt objects are not accepted',async()=>{
  const f=fixture();f.state.job='processing';await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));assert.equal(f.state.uploads,0);
  f.state.job='pending';f.state.paid=false;assert.equal((await ensureOrderPrintFiles(f.client,'order',f.renderer)).state,'ineligible');assert.equal(f.state.uploads,0);
  f.state.paid=true;f.shirts.pop();await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));assert.equal(f.state.uploads,0);
  const g=fixture();await ensureOrderPrintFiles(g.client,'order',g.renderer);const file=g.state.manifest[0];
  assert.ok(await downloadPrintFile(g.client,file));g.state.objects.set(file.storage_path,Buffer.from('corruption'));
  await assert.rejects(downloadPrintFile(g.client,file),/integrity/);
});

test('storage conflicts cannot silently overwrite archived print bytes',async()=>{
  const f=fixture();f.state.failCommit=true;await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));
  const path=[...f.state.objects.keys()][0];f.state.objects.set(path,Buffer.from('wrong'));
  await assert.rejects(ensureOrderPrintFiles(f.client,'order',f.renderer));assert.equal(f.state.job,'failed');assert.equal(f.state.manifest.length,0);
});

test('real Supabase RPC builders record a failed rendering attempt and remain retryable',async()=>{
  const f=fixture(),calls=[];
  const provider=createClient('https://test.invalid','test',{global:{fetch:async(url)=>{
    const name=String(url).split('/').pop();calls.push(name);
    return new Response(JSON.stringify(name==='claim_order_print_job'?{state:'claimed',lease:'lease',renderer_version:rendererVersion}:null),{status:200,headers:{'Content-Type':'application/json'}});
  }}});
  f.client.rpc=(...args)=>provider.rpc(...args);
  await assert.rejects(ensureOrderPrintFiles(f.client,'order',{...f.renderer,front:async()=>{throw new Error('render failure');}}),e=>e.status===503);
  assert.deepEqual(calls,['claim_order_print_job','fail_order_print_job']);
});
