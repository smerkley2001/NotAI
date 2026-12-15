import {templates} from '../src/collections.js';
import {collectionHtml} from '../lib/collection-page.js';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 const collection=templates.find(t=>'/'+t.slug===path);
 if(collection){res.setHeader('Content-Type','text/html');res.end(collectionHtml(collection));return;}
 try{const f='dist'+(path==='/'?'/index.html':path);res.setHeader('Content-Type',({'html':'text/html','js':'text/javascript','css':'text/css','png':'image/png'})[f.split('.').at(-1)]||'application/octet-stream');res.end(await readFile(f));}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{
 const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),events=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await context.route('**/api/growth?**',async r=>{const action=new URL(r.request().url()).searchParams.get('action');if(action==='status')return r.fulfill({json:{enabled:true}});if(action==='event'){events.push(r.request().postDataJSON());return r.fulfill({status:204});}if(action==='public-stories')return r.fulfill({json:{items:[],count:0,page:1}});return r.fulfill({status:404});});
 const rows=[];
 for(const style of [71,12,438])for(const size of ['S','M','L'])for(const color of (style===71?['black']:['black','royal'])){
   const i=['S','M','L'].indexOf(size);
   rows.push({id:String(rows.length+1),color_key:color,provider_product_id:style,price_minor:style===71?2799:2599,
     size_key:size,currency:'USD',measurements:{'Width (in)':18+i*2,'Length (in)':28+i}});
 }
 await context.route('**/api/occasions*',r=>r.fulfill({json:{occasions:[]}}));
 await context.route('**/product_variants?**',r=>r.fulfill({json:rows}));
 await context.route('**/api/shop-status*',r=>r.fulfill({json:{ordering_open:true,shipping_minor:0}}));
 await context.route('https://fonts.googleapis.com/**',r=>r.abort());
 page.setDefaultTimeout(11000);
 for(const width of [320,390,1280]){
   await page.setViewportSize({width,height:850});
   await page.goto(origin+'/dog-lovers?utm_medium=paid&utm_campaign=dog-lovers.ad1');
   await page.locator('.campaign-hero .mockup-art').waitFor();
   assert.equal(await page.locator('.campaign .shirt-mockup').count(),3);
   const action=await page.getByRole('link',{name:'Make this shirt yours'}).boundingBox();
   assert.ok(action.y+action.height<=850,'The campaign action is visible at entry');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 }
 assert.equal(events.length,0);
 const visit=page.waitForRequest(r=>r.url().endsWith('action=event')&&r.postDataJSON().event==='visit');
 await page.getByRole('button',{name:'Allow measurement'}).click();
 assert.equal((await visit).postDataJSON().campaign,'dog-lovers.ad1');
 const used=page.waitForRequest(r=>r.url().endsWith('action=event')&&r.postDataJSON().event==='idea_used');
 await page.getByRole('link',{name:'Make this shirt yours'}).click();
 assert.equal((await used).postDataJSON().idea_key,'dog-lovers-1');
 await page.locator('.preview-facts').getByText('U.S. shipping included').waitFor();
 assert.equal(await page.locator('#l1').inputValue(),'My dog sheds.');
 await page.locator('#l1').fill('Walking for biscuits');
 await page.locator('#scan-demo').click();
 assert.match(await page.locator('#demo-stage .mockup-art').getAttribute('alt'),/Walking for biscuits/);
 await page.locator('#demo-next').click();
 assert.equal(await page.locator('#demo-stage .shirt-mockup').getAttribute('data-side'),'back');
 await page.locator('#demo-next').click();await page.locator('#demo-next').click();
 assert.match(await page.locator('#demo-stage').innerText(),/\$3/);
 await page.locator('#demo-next').click();
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).some(k=>k.includes('referral'))),false);
 await page.setViewportSize({width:320,height:690});
 await page.locator('#mobile-preview').getByText('Shipping included').waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:/Switch to The Soft Everyday.*Royal/}).click();
 assert.equal(await page.locator('#shirt-style').inputValue(),'12');
 assert.equal(await page.locator('#shirt-size').inputValue(),'M');
 assert.equal(await page.locator('#l1').inputValue(),'Walking for biscuits');
 assert.equal(await page.locator('#shirts [data-color="royal"]').getAttribute('aria-pressed'),'true');
 await page.locator('#style-controls a[href*="sizes.html"]').first().click();
 await page.locator('.fit-measures input').first().fill('22');await page.locator('.fit-measures input').last().fill('30');
 await page.locator('.fit-measures select').selectOption('2.54');
 assert.equal(await page.locator('.fit-result').count(),2);
 await page.getByRole('button',{name:'Use The Classic · L'}).click();
 assert.equal(await page.locator('#shirt-style').inputValue(),'438');
 assert.equal(await page.locator('#shirt-size').inputValue(),'L');
 await page.locator('#share-design').click();
 await page.locator('.share-card canvas').waitFor();
 assert.equal(await page.locator('.share-card canvas').getAttribute('height'),'1080');
 await page.locator('.share-card select').selectOption('portrait');
 await page.waitForFunction(()=>document.querySelector('.share-card canvas')?.height===1350);
 const download=page.waitForEvent('download');await page.locator('.card-download').click();
 assert.equal((await download).suggestedFilename(),'notai-design-portrait.png');
 assert.equal(await page.getByRole('button',{name:'Create a link to this version'}).count(),0);
 await page.keyboard.press('Escape');
 await page.getByText('As a gift',{exact:true}).click();await page.locator('#gift-announcement').click();
 await page.getByLabel('Recipient name (optional)').fill('For family only');
 await page.locator('.share-card canvas').waitFor();await page.locator('.card-close').click();
 await page.locator('#review-shirt').click();
 await page.locator('#shirt-review').getByText('U.S. shipping included').waitFor();
 await page.locator('#continue-shirt').click();await page.waitForURL('**/signin.html?**');
 const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-unsaved-design')));
 assert.equal(saved.surprise,true);assert.equal(saved.preferred_size,'L');
 assert.equal(saved.design.line1,'Walking for biscuits');
 assert.ok(!JSON.stringify(events).includes('biscuits')&&!JSON.stringify(events).includes('family only'));
 assert.deepEqual(errors,[]);
 console.log('PASS: landing, opt-in attribution, scan demo, alternate garments, fit, image sharing and surprise gifts.');
}finally{await browser.close();server.close();}
