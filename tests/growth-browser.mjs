import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 try{const f='dist'+(path==='/'?'/index.html':path);res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','css':'text/css','png':'image/png'})[f.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(f));}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{
 const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),events=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await context.route('**/api/growth?**',async r=>{const action=new URL(r.request().url()).searchParams.get('action');if(action==='status')return r.fulfill({json:{enabled:true}});if(action==='event'){events.push(r.request().postDataJSON());return r.fulfill({status:204});}if(action==='public-stories')return r.fulfill({json:{items:[],count:0,page:1}});return r.fulfill({status:404});});
 let unsubscribed=0;
 await context.route('**/api/customer-mail?**',r=>{const a=new URL(r.request().url()).searchParams.get('action');if(a==='unsubscribe'){unsubscribed++;return r.fulfill({json:{ok:true}});}return r.fulfill({json:{enabled:false}});});
 await page.goto(origin);await page.waitForFunction(()=>typeof window.notaiDesigner?.artworkPng==='function');
 await page.getByRole('button',{name:'Allow measurement'}).waitFor();
 await page.locator('#browse-inspiration').click();
 await page.locator('#inspiration-category').selectOption('Pets');
 assert.equal(await page.locator('.inspiration-card').count(),3);
 await page.getByRole('button',{name:'Use idea: Dog person'}).click();
 assert.equal(await page.locator('#l1').inputValue(),'My dog gets me.');
 assert.equal(await page.locator('#l2').inputValue(),'Everyone else is learning.');
 assert.equal(await page.locator('#inspiration-dialog').isVisible(),false);
 assert.equal(events.length,0,'no tracking before affirmative choice');
 await page.getByRole('button',{name:'Allow measurement'}).click();
 await page.locator('#l1').fill('A personal test design');
 await page.waitForFunction(()=>window.notaiGrowthSent?.size>=3);
 await page.waitForTimeout(250);
 assert.ok(events.some(e=>e.event==='visit'));assert.ok(events.some(e=>e.event==='design_started'));assert.ok(events.some(e=>e.event==='personalized'));
 for(const event of events){assert.ok(!JSON.stringify(event).includes('A personal test design'));assert.ok(Object.keys(event).every(k=>['session_id','event','device','source','style','color','size','occasion'].includes(k)));}
 await page.locator('#shirts .shirt[data-color="red"]').click();
 await page.locator('#colors button').filter({hasNotText:'unused'}).evaluateAll(buttons=>{const b=buttons.find(x=>x.dataset.accentHex?.toLowerCase()==='#e63946'||x.getAttribute('aria-label')?.toLowerCase()==='red');if(!b)throw Error('Red accent not found');b.click();});
 await page.locator('#design-guidance').getByText('Your accent may be hard to see',{exact:false}).waitFor();
 await page.locator('#design-guidance button').first().click();
 await page.getByRole('button',{name:'Turn off measurement'}).click();
 const before=events.length;
 await page.locator('#l1').fill('Another unmeasured design');await page.waitForTimeout(300);assert.equal(events.length,before);
 await page.goto(origin+'/stories.html');await page.getByText('No approved stories yet.',{exact:false}).waitFor();assert.equal(await page.locator('.story-card').count(),0);
 await page.goto(origin+'/email-preferences.html#unsubscribe=00000000-0000-4000-8000-000000000123');
 assert.equal(unsubscribed,0);await page.locator('#unsubscribe').click();await page.getByText('You have been unsubscribed',{exact:false}).waitFor();assert.equal(unsubscribed,1);
 assert.deepEqual(errors,[]);console.log('PASS: editable inspiration, consent-gated measurement, privacy-safe payload, contrast advice, empty showcase and explicit unsubscribe.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
