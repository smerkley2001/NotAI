import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  try{const file='dist'+(path==='/'?'/index.html':path);const type=({'html':'text/html','js':'text/javascript','css':'text/css','png':'image/png'})[file.split('.').at(-1)]||'application/octet-stream';
    res.setHeader('Content-Type',type);res.end(await readFile(file));}catch{res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{
  const origin='http://127.0.0.1:'+server.address().port,context=await browser.newContext({viewport:{width:375,height:800}}),page=await context.newPage();
  await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
  await page.goto(origin);const menu=page.getByRole('button',{name:'Menu',exact:true});await menu.waitFor();await page.waitForFunction(()=>typeof window.notaiDesigner?.artworkPng==='function');
  assert.ok((await page.locator('.site-header').boundingBox()).height<85);
  await menu.click();assert.equal(await menu.getAttribute('aria-expanded'),'true');await menu.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
  await page.locator('#mobile-preview').waitFor();
  assert.equal(await page.locator('#font-cards input').count(),5);
  await page.locator('#font-cards input[value="Georgia"]').check();
  assert.equal(await page.locator('#font').inputValue(),'Georgia');
  assert.ok(await page.locator('#font-cards img').first().evaluate(async img=>{await img.decode();return img.naturalWidth>0;}));
  await page.locator('#font-cards input[value="Arial"]').check();
  await page.locator('#l1').fill('A live design');
  await page.waitForFunction(()=>document.querySelector('#mobile-preview-image .mockup-art')?.getAttribute('src')===document.getElementById('canonical-art').getAttribute('src'));
  await page.locator('#expand-preview').click();await page.locator('#expanded-preview[open]').waitFor();
  await page.locator('#expanded-back').click();assert.equal(await page.locator('#expanded-image .shirt-mockup').getAttribute('data-side'),'back');
  await page.keyboard.press('Escape');assert.equal(await page.locator('#expanded-preview').isVisible(),false);
  assert.equal(await page.locator('#l1').inputValue(),'A live design');
  await page.waitForFunction(()=>document.activeElement?.id==='expand-preview');
  await page.locator('#l1').fill('My avocado 🥑');await page.locator('#review-shirt').click();
  assert.equal(await page.locator('#l1').getAttribute('aria-invalid'),'true');assert.ok(await page.locator('#l1').evaluate(el=>el===document.activeElement));
  await page.locator('#l1').fill('I live in Illinois');await page.locator('#shirt-size').selectOption('XL');await page.locator('#review-shirt').click();await page.locator('dialog[open]').waitFor();
  assert.equal(await page.locator('#review-mockups .shirt-mockup').count(),2);
  for(const id of ['review-front','review-back'])assert.ok(await page.locator('#'+id).evaluate(async img=>{await img.decode();return img.naturalWidth===3000;}));
  assert.match(await page.locator('#review-choice').innerText(),/XL/);await page.locator('#return-edit').click();assert.equal(await page.locator('#l1').inputValue(),'I live in Illinois');
  await page.locator('#network-example summary').click();await page.locator('#sample-photos figure').first().waitFor();assert.equal(await page.locator('#sample-photos figure').count(),2);
  const sample=await context.newPage();await sample.goto(origin+'/try.html?example=scan');await sample.getByRole('heading',{name:'You scanned Sam’s shirt.'}).waitFor();
  assert.equal(await sample.evaluate(()=>sessionStorage.getItem('notai-demo')),null);
  await page.locator('#review-shirt').click();await page.locator('#continue-shirt').click();await page.waitForURL('**/signin.html?**');
  const draft=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-unsaved-design')));
  assert.equal(draft.review,true);assert.equal(draft.preferred_size,'XL');assert.equal(draft.design.line1,'I live in Illinois');
  await page.goto(origin+'/order.html?id=00000000-0000-4000-8000-000000000123#shipments');await page.waitForURL('**/signin.html?**');
  assert.equal(new URL(page.url()).searchParams.get('next'),'/order.html?id=00000000-0000-4000-8000-000000000123#shipments');
  await page.goto(origin+'/order.html?id=00000000-0000-4000-8000-000000000123#share-your-story');await page.waitForURL('**/signin.html?**');
  assert.equal(new URL(page.url()).searchParams.get('next'),'/order.html?id=00000000-0000-4000-8000-000000000123#share-your-story');
  await page.setViewportSize({width:1280,height:800});await page.goto(origin);await page.locator('.site-header').waitFor();assert.equal(await menu.isVisible(),false);
  console.log('Mobile and desktop storefront, guest proof, scan demo, draft continuation and order return links passed.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
