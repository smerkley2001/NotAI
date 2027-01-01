import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {draftStorageKey} from '../src/shirt-continuation.js';
const server=createServer(async(req,res)=>{
  try{let file=new URL(req.url,'http://localhost').pathname;if(file==='/')file='/index.html';const target=path.resolve('dist','.'+file);if(!target.startsWith(path.resolve('dist')+path.sep))throw Error();const data=await readFile(target);res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');res.end(data);}catch{res.statusCode=404;res.end();}
});
await new Promise(r=>server.listen(4187,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const user={id:'00000000-0000-4000-8000-000000000081',email:'test@example.invalid',is_anonymous:false};
  const session={access_token:'test-token',refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user};
  await page.addInitScript(({session})=>{if(!sessionStorage.getItem('signed-out'))localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session));},{session});
  await page.route('https://fonts.googleapis.com/**',r=>r.abort());
  await page.route('https://dompwdardnqvmoncawrk.supabase.co/**',route=>route.fulfill({json:route.request().url().includes('/auth/v1/user')?user:route.request().url().includes('/profiles')?{id:user.id,archived_at:null}:[]}));
  await page.route('**/api/occasions**',r=>r.fulfill({json:{occasions:[]}}));
  await page.route('**/api/shop-status',r=>r.fulfill({json:{enabled:false}}));
  let calls=0,release,request,fail=false;
  const suggestions=[{line1:'Dad jokes on repeat',line2:'Soccer in my soul'},{line1:'My team calls me Dad',line2:'My jokes need practice'},{line1:'Proud dad, loud fan',line2:'Still working on my jokes'}];
  await page.route('**/api/suggest',async route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{available:true}});
    calls++;request=route.request().postDataJSON();await new Promise(resolve=>release=resolve);
    await route.fulfill({status:fail?503:200,json:fail?{error:'AI wording help is busy. Please try again in a few minutes.'}:{suggestions}});
  });
  await page.goto('http://127.0.0.1:4187/');assert.equal(await page.locator('#wording-help').getAttribute('open'),'');
  assert.equal(await page.locator('#edit-controls #wording-help').count(),1);
  assert.equal(await page.locator('#save-controls #wording-help').count(),0);
  assert.equal(await page.locator('#word-idea').isVisible(),true);
  const first=await page.locator('#l1').inputValue();
  await page.locator('#suggest-words').click();assert.equal(calls,0);assert.match(await page.locator('#word-status').innerText(),/Tell us/);
  await page.locator('#word-idea').fill('A soccer dad who loves terrible jokes');
  assert.equal(await page.locator('#word-idea-count').textContent(),'37/300');
  assert.match(await page.locator('#word-count').textContent(),/First line/);
  await page.locator('#suggest-words').click();
  await page.getByText('Creating three ideas for your shirt…',{exact:true}).waitFor();assert.equal(await page.locator('#suggest-words').isDisabled(),true);
  while(!release)await page.waitForTimeout(20);assert.equal(request.font_key,'modern');release();
  await page.getByRole('button',{name:'Use idea 1',exact:true}).waitFor();assert.equal(await page.locator('#l1').inputValue(),first);
  await page.getByRole('button',{name:'Use idea 2',exact:true}).click();assert.equal(await page.locator('#l1').inputValue(),suggestions[1].line1);assert.equal(await page.locator('#l2').inputValue(),suggestions[1].line2);
  assert.match(await page.locator('#word-status').innerText(),/Idea 2 applied/);
  const draft=await page.evaluate(key=>JSON.parse(sessionStorage.getItem(key)),draftStorageKey(null,user.id));
  assert.equal(draft.design.line1,suggestions[1].line1);
  assert.equal(draft.design.line2,suggestions[1].line2);
  assert.equal(draft.account_id,user.id);
  assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),draftStorageKey(null)),null);
  fail=true;release=null;await page.locator('#suggest-words').click();while(!release)await page.waitForTimeout(20);release();await page.getByText('AI wording help is busy. Please try again in a few minutes.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Use idea 1',exact:true}).count(),1);assert.equal(await page.locator('#suggest-words').isEnabled(),true);
  for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);}
  await page.setViewportSize({width:390,height:844});await page.locator('#wording-help').screenshot({path:path.join(tmpdir(),'notai-wording-mobile.png')});
  await page.evaluate(()=>{localStorage.clear();sessionStorage.setItem('signed-out','1');});await page.reload();assert.equal(await page.locator('#wording-help').getAttribute('open'),'');await page.locator('#word-idea').fill('A soccer dad');await page.locator('#suggest-words').click();
  assert.notEqual(await page.locator('#l1').inputValue(),suggestions[1].line1);
  await page.getByRole('link',{name:'Sign in for wording help'}).waitFor();assert.equal(calls,2);assert.deepEqual(errors,[]);
  console.log('PASS wording: blank input, loading, three ideas, explicit selection, draft preservation, retry, sign-in and mobile/desktop layout');
}finally{await browser.close();server.close();}
