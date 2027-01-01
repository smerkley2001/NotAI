import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const server=createServer(async(req,res)=>{
  try{
    const file=new URL(req.url,'http://localhost').pathname;
    const target=path.resolve('dist','.'+(file==='/'?'/index.html':file));
    if(!target.startsWith(path.resolve('dist')+path.sep))throw new Error();
    const data=await readFile(target);
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');
    res.end(data);
  }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
const uid='00000000-0000-4000-8000-000000000081',pid='10000000-0000-4000-8000-000000000081',did='20000000-0000-4000-8000-000000000081';
const revision=n=>'30000000-0000-4000-8000-'+String(n).padStart(12,'0');
const user={id:uid,email:'test@example.invalid',is_anonymous:false,user_metadata:{}};
const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';
const session={access_token:jwt,refresh_token:'test',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user};
const errors=[];
async function scenario({signed=true,hasProfile=true}={}){
  const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
  if(signed)await context.addInitScript(session=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),session);
  const state={profile:hasProfile,name:'My saved shirt',rows:[{id:revision(1),revision_number:1,line1:'Saved words',line2:'A soccer fan',shirt_color:'charcoal',accent_color:'#22b8ff',font_key:'modern',icon_key:'soccer',created_at:'2026-11-01T12:00:00Z'}],release:null,wait:null,saveStarted:null};
  const receipts=new Map();
  state.keys=[];state.reads=0;
  await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',async route=>{
    const req=route.request(),url=new URL(req.url()),key=url.pathname.split('/').pop();
    let body=null,status=200;
    if(key==='user')body=user;
    if(key==='profiles')body=state.profile?{id:pid,full_name:'Fixture Human',archived_at:null}:null;
    if(['designs','design_revisions'].includes(key)){
      state.reads++;
      if(state.failReads)return route.fulfill({status:400,json:{message:'Read unavailable'}});
    }
    if(key==='designs')body={id:did,name:state.name,archived_at:null};
    if(key==='design_revisions'){
      const id=url.searchParams.get('id')?.replace('eq.','');
      body=req.headers().accept?.includes('object')?(state.rows.find(r=>r.id===id)||state.rows[0]):state.rows;
    }
    if(key==='list_my_designs')body=[{id:did,name:state.name,revision:state.rows[0],updated_at:state.rows[0].created_at}];
    if(key==='share_design')body='a'.repeat(32);
    if(key==='save_design'){
      const data=req.postDataJSON();
      assert.match(data.p_request_key,/^[a-f0-9-]{36}$/);
      state.keys.push(data.p_request_key);
      if(receipts.has(data.p_request_key))return route.fulfill({json:receipts.get(data.p_request_key)});
      state.saveStarted?.();
      if(state.wait)await state.wait;
      if(data.p_design_id&&data.p_expected_revision!==state.rows[0].revision_number){
        status=409;body={code:'40001',message:'Design changed in another tab'};
      }else{
        const n=state.rows[0].revision_number+1;
        state.rows.unshift({...state.rows[0],...data.p_design,id:revision(n),revision_number:n});
        state.name=data.p_name;
        body={design_id:did,revision_id:revision(n),revision_number:n,revision:state.rows[0]};
        receipts.set(data.p_request_key,body);
        if(state.loseResponse){state.loseResponse=false;return route.fulfill({status:400,json:{message:'Lost save response'}});}
      }
    }
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  });
  await context.route('**/api/shop-status*',r=>r.fulfill({json:{ordering_open:true,shipping_minor:599}}));
  await context.route('**/api/shirt-stock*',r=>r.fulfill({json:{stock:{}}}));
  await context.route('**/api/occasions*',r=>r.fulfill({json:{occasions:[]}}));
  await context.route('**/rest/v1/product_variants?**',r=>r.fulfill({json:['black','charcoal'].flatMap(color_key=>['M','XL'].map(size_key=>({
    id:color_key+'-'+size_key,provider_product_id:71,product_name:'Test shirt',size_key,color_key,price_minor:2799,currency:'USD'
  })))}));
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  const editor=async(url='/index.html?design='+did)=>{
    await page.goto(origin+url);
    await page.locator('#canonical-art[src]').waitFor();
    if(url.includes('design='))await page.locator('#proof-link').waitFor();
  };
  return {page,context,state,editor};
}
try{
  const s=await scenario();
  await s.editor();
  const exported=await s.page.evaluate(async()=>{
    const image=new Image();image.src=await window.notaiDesigner.artworkPng();await image.decode();
    const art=document.getElementById('canonical-art');await art.decode();
    const canvas=document.createElement('canvas');canvas.width=1000;canvas.height=1200;
    const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
    const actual=ctx.getImageData(0,0,1000,1200).data;
    ctx.clearRect(0,0,1000,1200);ctx.drawImage(art,0,0,1000,1200);
    const expected=ctx.getImageData(0,0,1000,1200).data;
    return actual.every((value,i)=>value===expected[i]);
  });
  assert.equal(exported,true,'AI upload contains the complete proof at the expected scale');
  const savedStatus=await s.page.locator('#status').innerText();
  await s.page.locator('#backBtn').click();
  await s.page.locator('#frontBtn').click();
  assert.equal(await s.page.locator('#status').innerText(),savedStatus,'View changes keep the saved state');
  await s.page.locator('#share-design').click();
  assert.equal(await s.page.locator('#share-url').isVisible(),false);
  await s.page.getByRole('button',{name:'Create a link to this version'}).click();
  await s.page.locator('#share-url').waitFor();
  assert.equal(await s.page.locator('#share-url').inputValue(),'https://notaijusti.com/d/'+'a'.repeat(32));
  await s.page.keyboard.press('Escape');
  await s.page.locator('#shirt-size').selectOption('XL');
  assert.equal(await s.page.locator('#proof-link').getAttribute('href'),'#','Changing size requires saving the new choice');
  await s.page.locator('#l1').fill('Current words for my proof');
  assert.equal(await s.page.locator('#proof-link').getAttribute('href'),'#');
  await s.page.locator('#proof-link').click();
  await s.page.locator('.exact-proof summary').click();
  await s.page.getByRole('img',{name:/^Print proof:/}).waitFor();
  assert.match(await s.page.getByRole('img',{name:/^Print proof:/}).getAttribute('alt'),/Current words for my proof/);
  assert.equal(new URL(s.page.url()).searchParams.get('size'),'XL');
  assert.equal(new URL(s.page.url()).pathname,'/checkout.html');
  assert.equal(await s.page.locator('#variant').inputValue(),'charcoal-XL');
  await s.editor();

  let started;
  const began=new Promise(r=>started=r);
  s.state.saveStarted=started;
  s.state.wait=new Promise(r=>s.state.release=r);
  await s.page.locator('#l1').fill('First edit');
  await s.page.locator('#save-design').click();
  await began;
  await s.page.locator('#l1').fill('Second edit during save');
  s.state.release();
  await s.page.waitForFunction(()=>document.getElementById('status').textContent.includes('newer edits'));
  assert.equal(await s.page.locator('#l1').inputValue(),'Second edit during save');
  await s.page.reload();
  await s.page.waitForFunction(()=>document.getElementById('status').textContent.includes('unsaved idea is back'));
  assert.equal(await s.page.locator('#l1').inputValue(),'Second edit during save');
  s.state.rows.unshift({...s.state.rows[0],id:revision(90),revision_number:90,line1:'Other tab saved this'});
  await s.page.reload();
  await s.page.waitForFunction(()=>document.getElementById('status').textContent.includes('unsaved idea is back'));
  await s.page.locator('#save-design').click();
  await s.page.waitForFunction(()=>document.getElementById('status').textContent.includes('another tab'));
  assert.equal(await s.page.locator('#l1').inputValue(),'Second edit during save');
  await s.page.locator('#save-copy').click();
  await s.page.waitForFunction(()=>document.getElementById('status').textContent.includes('copy is saved'));

  for(const width of [320,390,1440]){
    await s.page.setViewportSize({width,height:844});
    await s.page.evaluate(()=>window.scrollTo(0,0));
    const step=s.page.getByRole('link',{name:'Make it personal',exact:true});
    const bounds=await step.boundingBox();
    assert.ok(bounds.y>=0&&bounds.y+bounds.height<844,'Editor shortcut appears on the first screen');
    await step.click();
    const input=await s.page.locator('#l1').boundingBox();
    assert.ok(input.y>=0&&input.y+input.height<844,'Shortcut reaches the editable wording');
  }
  const editorArt=await s.page.locator('#canonical-art').getAttribute('src');
  await s.page.goto(origin+'/designs.html');
  await s.page.locator('.design-preview .mockup-art').waitFor();
  assert.equal(await s.page.locator('.design-preview .mockup-art').getAttribute('src'),editorArt,'Gallery uses the same proof');
  const top=await s.page.locator('.mockup-art').evaluate(img=>{
    const p=img.parentElement.getBoundingClientRect(),r=img.getBoundingClientRect();
    return (r.top-p.top)/p.height;
  });
  assert.ok(Math.abs(top-.37)<.002,'Gallery places proof below the collar');
  await s.context.close();

  const retry=await scenario();
  await retry.editor('/');
  await retry.page.locator('#l1').fill('My recoverable design');
  retry.state.loseResponse=true;
  await retry.page.locator('#save-design').click();
  await retry.page.getByText('Lost save response',{exact:true}).waitFor();
  await retry.page.reload();
  await retry.page.getByText(/Your unsaved idea is back/).waitFor();
  retry.state.failReads=true;
  const reads=retry.state.reads;
  await retry.page.locator('#save-design').click();
  await retry.page.getByText('Design saved as version 2.',{exact:true}).waitFor();
  assert.equal(retry.state.keys[0],retry.state.keys[1]);
  assert.equal(retry.state.rows.length,2);
  assert.equal(new URL(retry.page.url()).searchParams.get('design'),did);
  assert.equal(await retry.page.locator('#l1').inputValue(),'My recoverable design');
  retry.state.loseResponse=true;
  await retry.page.locator('#save-copy').click();
  await retry.page.getByText('Lost save response',{exact:true}).waitFor();
  await retry.page.locator('#save-copy').click();
  await retry.page.getByText('Your copy is saved.',{exact:true}).waitFor();
  assert.notEqual(retry.state.keys[1],retry.state.keys[2]);
  assert.equal(retry.state.keys[2],retry.state.keys[3]);
  assert.equal(retry.state.rows.length,3);
  assert.equal(retry.state.reads,reads,'A committed save must not depend on a following read');
  assert.match(await retry.page.locator('#proof-link').getAttribute('href'),new RegExp(revision(3)));
  await retry.context.close();

  const switcher=await scenario();
  const second='20000000-0000-4000-8000-000000000082';
  await switcher.editor();
  await switcher.page.locator('#l1').fill('First design in progress');
  await switcher.page.locator('#shirt-size').selectOption('XL');
  await switcher.editor('/index.html?design='+second);
  await switcher.page.getByText('Saved version 1.',{exact:true}).waitFor();
  assert.equal(await switcher.page.locator('#l1').inputValue(),'Saved words');
  await switcher.page.locator('#l1').fill('Second design in progress');
  for(const [id,words] of [[did,'First design in progress'],[second,'Second design in progress']]){
    await switcher.editor('/index.html?design='+id);
    await switcher.page.getByText(/Your unsaved idea is back/).waitFor();
    assert.equal(await switcher.page.locator('#l1').inputValue(),words);
    if(id===did)assert.equal(await switcher.page.locator('#shirt-size').inputValue(),'XL');
  }
  await switcher.context.close();

  const incomplete=await scenario({hasProfile:false});
  await incomplete.editor('/');
  await incomplete.page.locator('#l1').fill('My idea before my profile');
  await incomplete.page.locator('#save-design').click();
  await incomplete.page.waitForFunction(()=>document.getElementById('status').textContent.includes('profile'));
  await incomplete.page.getByRole('link',{name:'Complete my profile',exact:true}).click();
  await incomplete.page.waitForURL('**/account.html');
  incomplete.state.profile=true;
  await incomplete.editor('/');
  await incomplete.page.waitForFunction(()=>document.getElementById('status').textContent.includes('unsaved idea is back'));
  assert.equal(await incomplete.page.locator('#l1').inputValue(),'My idea before my profile');
  await incomplete.context.close();

  const guest=await scenario({signed:false});
  await guest.editor('/');
  await guest.page.locator('#l1').fill('My idea before signing in');
  await guest.page.locator('#save-design').click();
  await guest.page.waitForURL('**/signin.html?next=*');
  await guest.page.evaluate(session=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),session);
  await guest.editor('/');
  await guest.page.waitForFunction(()=>document.getElementById('status').textContent.includes('unsaved idea is back'));
  assert.equal(await guest.page.locator('#l1').inputValue(),'My idea before signing in');
  await guest.context.close();

  assert.deepEqual(errors,[]);
  console.log('PASS complete AI artwork, current proof, view toggles, slow saves, reload recovery, revision conflicts, account detours, mobile shortcuts, canonical gallery');
}finally{
  await browser.close();
  server.close();
}
