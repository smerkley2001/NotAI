import {tmpdir} from 'node:os';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{try{let file=new URL(req.url,'http://localhost').pathname;if(/^\/s\//.test(file))file='/shirt.html';if(/^\/d\//.test(file))file='/share.html';if(/^\/gift\//.test(file))file='/gift.html';if(file==='/')file='/index.html';const target=path.resolve('dist','.'+file);if(!target.startsWith(path.resolve('dist')+path.sep))throw new Error();const data=await readFile(target);res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');res.end(data);}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(4179,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const uid='00000000-0000-4000-8000-000000000041';const profile='10000000-0000-4000-8000-000000000041';const revision='20000000-0000-4000-8000-000000000041';const variantUuid='30000000-0000-4000-8000-000000000041';const order='40000000-0000-4000-8000-000000000041';const shirt='50000000-0000-4000-8000-000000000041';const token='a'.repeat(32);const user={id:uid,email:'test@example.invalid',aud:'authenticated',is_anonymous:false,role:'authenticated',app_metadata:{},user_metadata:{}};const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';const session={access_token:jwt,refresh_token:'test',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user};await context.addInitScript(({session})=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),{session});

const variant={id:variantUuid,sku:'BLACK_M',product_name:'Cotton tee',color_key:'black',size_key:'M',price_minor:2799,currency:'USD',active:false,fulfillment_provider:'Manual',provider_variant_id:''};
let body={readiness:{database:true,stripe:false,webhook:false,enabled:false,mode:'missing'},settings:{ordering_open:false,shipping_minor:599,fulfillment_note:'Made to order'},variants:[variant],orders:[{id:order,order_number:7,payment_status:'paid',fulfillment_status:'unfulfilled',total_minor:3398,currency:'USD'}]};const requests=[];
await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({auth_user_id:uid})}));
const ownerRoute=/\/api\/owner(?:\?|$)/;
const ownerReads=[];
await context.route(ownerRoute,async route=>{
  const q=new URL(route.request().url()).searchParams;
  if(route.request().method()==='POST'){
    const b=route.request().postDataJSON();requests.push(b);
    if(b.action==='settings')body.settings=b;
    return route.fulfill({json:{saved:true}});
  }
  ownerReads.push(Object.fromEntries(q));
  const data=q.get('list')==='occasions'?{occasions:[]}:q.get('list')==='orders'?{orders:body.orders}:q.get('view')==='products'?{readiness:body.readiness,variants:body.variants}:{readiness:body.readiness,settings:body.settings};
  return route.fulfill({json:data});
});
await page.goto('http://127.0.0.1:4179/owner.html');await page.getByText('Payment mode: missing.',{exact:false}).waitFor();
assert.equal(await page.locator('form').count(),0);
assert.equal(ownerReads[0].view,'dashboard');
const menu=page.getByRole('navigation',{name:'Owner menu'});
const toggle=menu.getByRole('button',{name:'Owner menu'});
await toggle.click();
assert.deepEqual(await menu.locator('a').evaluateAll(links=>links.map(a=>a.pathname+a.hash)),[
  '/owner.html','/owner-orders.html','/fulfillment.html','/owner-products.html','/owner-occasions.html','/owner-growth.html',
  '/finances.html','/finance-entry.html','/owner-shipping.html','/owner-payments.html','/owner-access.html'
]);
await menu.getByRole('link',{name:'Products and sizes'}).click();
await page.getByRole('button',{name:'Edit product'}).waitFor();
assert.equal(await toggle.getAttribute('aria-expanded'),'false');
assert.equal(await page.locator('#settings-form,#owner-orders,#readiness').count(),0);
await page.setViewportSize({width:1280,height:800});
assert.equal(await menu.locator('[aria-current=page]').innerText(),'Products and sizes');
assert.ok((await menu.boundingBox()).x+(await menu.boundingBox()).width<=(await page.locator('main').boundingBox()).x);
await page.setViewportSize({width:390,height:844});
await toggle.click();await page.keyboard.press('Escape');assert.equal(await toggle.evaluate(b=>b===document.activeElement),true);
await page.getByRole('button',{name:'Edit product'}).click();assert.equal(await page.getByLabel('Unique SKU').inputValue(),'BLACK_M');
await page.locator('#active').check();
await page.getByRole('button',{name:'Save product',exact:true}).click();
await page.getByText(/Active products need Printful/).waitFor();
assert.equal(requests.length,0);
await page.locator('#active').uncheck();
await page.getByLabel('Shirt price (USD)').fill('29.99');await page.getByRole('button',{name:'Save product',exact:true}).click();
await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();assert.equal(requests[0].price_minor,2999);
await page.goto('http://127.0.0.1:4179/owner-shipping.html');await page.locator('#owner-content').waitFor();
assert.equal(await page.getByLabel('Flat shipping per order').inputValue(),'5.99');
await page.getByLabel('Flat shipping per order').fill('0.00');
await page.getByRole('button',{name:'Save shop settings'}).click();
await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();
assert.equal(requests.at(-1).shipping_minor,0);
await page.reload();
await page.locator('#owner-content').waitFor();
assert.equal(await page.getByLabel('Flat shipping per order').inputValue(),'0.00');
await page.getByLabel('Flat shipping per order').fill('6.99');await page.getByRole('button',{name:'Save shop settings'}).click();
await page.getByRole('status').filter({hasText:'Saved.'}).waitFor();assert.equal(requests.at(-1).shipping_minor,699);
await page.goto('http://127.0.0.1:4179/owner-payments.html');await page.locator('#readiness li').first().waitFor();
assert.equal(await page.locator('details').filter({has:page.locator('#webhook-url')}).getAttribute('open'),null);
await page.getByText('Setup instructions and technical configuration',{exact:true}).click();await page.locator('#webhook-url').waitFor();
await page.goto('http://127.0.0.1:4179/owner.html?payment=sales#orders');await page.waitForURL('**/owner-orders.html?payment=sales');
await page.getByRole('link',{name:'Open in Fulfillment desk'}).waitFor();
assert.equal(await page.getByRole('link',{name:'Open in Fulfillment desk'}).getAttribute('href'),'/fulfillment.html?payment=all&production=all#'+order);
assert.equal(await page.getByLabel('Payment status').inputValue(),'sales');
for(const [hash,destination] of [['products-and-sizes','products'],['shipping-settings','shipping'],['payments','payments']]){
  await page.goto('http://127.0.0.1:4179/owner.html#'+hash);await page.waitForURL('**/owner-'+destination+'.html');await page.locator('#owner-content').waitFor();
}
for(const destination of ['owner','owner-products','owner-shipping','owner-payments','owner-orders']){
  await page.goto('http://127.0.0.1:4179/'+destination+'.html');await page.locator('#owner-content').waitFor();
  await page.setViewportSize({width:320,height:800});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}
await page.goto('http://127.0.0.1:4179/owner.html');await page.locator('#owner-content').waitFor();
await page.screenshot({path:path.join(tmpdir(),'notai-owner-mobile.png'),fullPage:true});assert.deepEqual(errors,[]);
await context.unroute(ownerRoute);await context.route(ownerRoute,route=>route.fulfill({status:403,json:{error:'Owner access required.'}}));
for(const destination of ['owner','owner-products','owner-shipping','owner-payments','owner-orders']){
  await page.goto('http://127.0.0.1:4179/'+destination+'.html');await page.getByRole('status').filter({hasText:'Owner access required.'}).waitFor();
  assert.equal(await page.locator('#owner-content').isVisible(),false);assert.equal(await menu.count(),0);
}
console.log('PASS separate owner pages, product/shipping saves, legacy links, access denial and mobile layout');

await context.unroute('https://dompwdardnqvmoncawrk.supabase.co/**');
await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>{
 const api=new URL(r.request().url()).pathname;
 return r.fulfill({json:api.endsWith('/user')?user:api.endsWith('/profiles')?{id:profile,archived_at:null}:{auth_user_id:uid}});
});
const garment={product_name:'Bella+Canvas 3001',fulfillment_provider:'Printful',color:'black',size:'2XL'};
const queue={paid_at:new Date(Date.now()-3*3600000).toISOString(),payment_status:'paid',fulfillment_status:'unfulfilled',id:order,order_number:42,order_items:[{product_snapshot:garment,quantity:2}],
 order_print_jobs:{state:'ready'},printful_submissions:{state:'awaiting_approval'}};
const preparing={payment_status:'paid',fulfillment_status:'unfulfilled',id:shirt,order_number:43,order_print_jobs:{state:'pending'},order_items:[
 {product_snapshot:{...garment,color:'navy',size:'S'},quantity:3},
 {product_snapshot:{...garment,color:'white',size:'M'},quantity:1},
 {product_snapshot:{product_name:'Legacy shirt'},quantity:1}]};
const quote={quote_id:revision,paid_minor:5598,cost:{total:3500,breakdown:{subtotal:3000,shipping:500,tax:0}},
 recipient:{name:'Test Human',address1:'123 Test Way',city:'Austin',state_code:'TX',zip:'78701',country_code:'US'},
 units:[1,2].map(n=>({id:String(n),product:'Bella+Canvas 3001',variant:4020,size:'2XL',color:'Black',front:'/shirt-black-front.png',back:'/shirt-black-back.png?shirt='+n}))};
let buyerRequests=[{id:shirt,order_id:order,order_number:42,reason:'cancel',message:'Please stop printing.',created_at:new Date().toISOString()}];
const deskActions=[];let priceChanged=true,priceFails=true,pending=true,layoutFails=true;
await context.route('**/api/fulfillment?errors=*',route=>route.fulfill({json:{errors:[{
  occurred_at:'2026-12-01T18:00:00Z',stage:'confirm',http_status:400,code:'BadRequest',
  detail:'Print file unavailable.',request_id:'demo-request'
}]}}));

const layout={image:'/shirt-black-front.png',background:null,color:'#fff',aspect:0.8,overlay:false,left:25,top:30,width:50,height:45};
function requestView(page){
 const count=buyerRequests.length?51:0;
 return {requests:page===1?buyerRequests:[{...buyerRequests[0],id:order,order_number:92,reason:'delivery'}],
   requestPage:{total:count,page,pages:count?3:1,page_size:25}};
}
await context.route('**/api/fulfillment?requests=*',route=>route.fulfill({json:requestView(Number(new URL(route.request().url()).searchParams.get('requests')))}));
await context.route('**/api/fulfillment',async route=>{
 if(route.request().method()==='GET')return route.fulfill({json:{orders:[queue,preparing],...requestView(1)}});
 const b=route.request().postDataJSON();deskActions.push(b);
 if(b.action==='answer_request'){
   assert.equal(b.decision,'declined');assert.equal(b.request_id,shirt);assert.equal(b.order_id,order);assert.equal(b.reply,'We reviewed this.');
   buyerRequests=[];return route.fulfill({json:{answered:true}});
 }
 if(b.action==='preview_print_files')return route.fulfill({json:{units:quote.units}});
 if(b.action==='preview_garments'){
   if(layoutFails){layoutFails=false;return route.fulfill({status:503,json:{error:'Layout unavailable'}});}
   return route.fulfill({json:{layouts:{4020:{front:layout,back:{...layout,image:'/shirt-black-back.png'}}}}});
 }
 if(b.action==='review_printful'){
   if(priceFails){priceFails=false;return route.fulfill({status:503,json:{error:'Printful could not be reached.'}});}
   if(pending){pending=false;return route.fulfill({json:{pending:true,estimate_ticket:{id:'ticket'}}});}
   return route.fulfill({json:quote});
 }
 if(b.action==='refresh_printful'&&queue.printful_submissions.interrupted){
   queue.printful_submissions={state:'awaiting_approval',review_reason:'check_draft'};
   return route.fulfill({json:{state:'awaiting_approval'}});
 }
 if(b.action==='refresh_printful')return route.fulfill({json:{state:queue.printful_submissions.provider_status}});
 if(b.action==='review_printful_retry')return route.fulfill({json:{...quote,margin:{net:-325,fees:175,pretax:4000,reward:300},retry:true,provider_id:4321,quote_id:'retry-ticket'}});
 if(b.action==='approve_printful_retry'){
   assert.equal(b.quote_id,'retry-ticket');assert.equal(b.accepted_loss_minor,325);
   queue.printful_submissions={state:'submitted',provider_status:'pending',provider_id:4321,submitted_at:new Date().toISOString()};
   queue.fulfillment_status='in_production';
   return route.fulfill({json:{state:'submitted',provider_id:4321}});
 }
 assert.equal(b.action,'approve_printful');assert.equal(b.quote_id,quote.quote_id);
 if(priceChanged){priceChanged=false;quote.cost.total=3975;return route.fulfill({status:409,json:{error:'Printful’s cost increased. Review the new total before sending.'}});}
 queue.printful_submissions={state:'submitted',provider_status:'pending',provider_id:4321,submitted_at:new Date().toISOString()};
 return route.fulfill({json:{state:'submitted',provider_id:4321}});
});
await page.goto('http://127.0.0.1:4179/fulfillment.html');await page.getByText('Awaiting your approval.').waitFor();assert.equal(await menu.locator('[aria-current]').textContent(),'Fulfillment desk');
assert.match(await page.locator('time.order-age').innerText(),/Paid 3h/);
assert.equal(await page.locator('time.order-age.attention').count(),0);
await context.route('**/api/fulfillment?number=90',r=>r.fulfill({json:{
 orders:[{...preparing,order_number:90,fulfillment_status:'delivered',paid_at:queue.paid_at}],...requestView(1)
}}));
const findOrder=page.getByLabel('Find order by number');
await findOrder.fill(' #90 ');
await page.getByRole('heading',{name:'Order #90',exact:true}).waitFor();
assert.equal(await page.locator('time.order-age').count(),0);
await findOrder.press('Escape');
await page.getByText('Awaiting your approval.').waitFor();
assert.equal(await page.getByLabel('Payment status').inputValue(),'paid');
assert.equal(await page.getByLabel('Production status').inputValue(),'open');
const readyShirts=page.getByRole('list',{name:'Shirts in order 42'});
const otherShirts=page.getByRole('list',{name:'Shirts in order 43'}).getByRole('listitem');
assert.deepEqual(await readyShirts.locator('dt').allTextContents(),['Color','Size','Quantity']);
assert.deepEqual(await readyShirts.locator('dd').allTextContents(),['Black','2XL','2']);
assert.deepEqual(await otherShirts.nth(0).locator('dd').allTextContents(),['Navy','S','3']);
assert.deepEqual(await otherShirts.nth(1).locator('dd').allTextContents(),['White','M','1']);
assert.deepEqual(await otherShirts.nth(2).locator('dd').allTextContents(),['Not recorded','Not recorded','1']);
assert.equal(deskActions.length,0);
await page.getByText('Order #42 · Cancellation before production').click();
await page.getByText('Please stop printing.').waitFor();
await page.getByLabel('Response for customer').fill('We reviewed this.');
const requestPager=page.getByRole('form',{name:'Customer request pages'});
await requestPager.getByRole('spinbutton').fill('3');await requestPager.getByRole('spinbutton').press('Enter');
await page.getByText('Order #92 · Order or delivery question').waitFor();
await requestPager.getByRole('spinbutton').fill('1');await requestPager.getByRole('spinbutton').press('Enter');
await page.getByText('Order #42 · Cancellation before production').click();
assert.equal(await page.getByLabel('Response for customer').inputValue(),'We reviewed this.');
const decline=page.getByRole('button',{name:'Decline cancellation and reply'});
await decline.click();assert.equal(deskActions.length,0);
await page.getByLabel(/declining this cancellation/).check();
await decline.click();
await page.getByText('Response posted on order #42.').waitFor();
assert.deepEqual(deskActions.map(b=>b.action),['answer_request']);
assert.equal(buyerRequests.length,0);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
assert.equal(await page.getByRole('button',{name:'Approve and send to Printful'}).count(),0);
assert.equal(await page.getByRole('button',{name:'Record shipment'}).count(),0);
queue.printful_submissions={state:'submitting',interrupted:false};
await page.reload();await page.getByText('Submission in progress.').waitFor();
assert.equal(await page.getByRole('button',{name:'Check interrupted submission'}).count(),0);
queue.printful_submissions.interrupted=true;
await page.reload();
await page.getByRole('button',{name:'Check interrupted submission'}).press('Enter');
await page.getByRole('button',{name:'Review for Printful'}).waitFor();
assert.equal(deskActions.at(-1).action,'refresh_printful');
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await context.route('**/api/fulfillment?from=*',route=>route.fulfill({json:{orders:[queue,preparing],...requestView(1)}}));
await page.clock.setFixedTime(new Date('2026-03-08T05:59:00Z'));
await page.getByRole('button',{name:'Today',exact:true}).click();
await page.waitForFunction(()=>new URL(location.href).searchParams.get('from')==='2026-03-07');
await page.getByRole('button',{name:'Review for Printful'}).click();
await page.getByRole('button',{name:'Retry estimate'}).waitFor();
await page.clock.setFixedTime(new Date('2026-03-08T06:01:00Z'));
await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
await page.getByText(/The date changed/).waitFor();
assert.equal(new URL(page.url()).searchParams.get('from'),'2026-03-07');
await page.getByRole('button',{name:'Enlarge Personalized front'}).first().waitFor();
assert.deepEqual(await page.locator('.fulfillment-review .garment-choices').first().locator('dd').allTextContents(),['Black','2XL']);
assert.equal(await page.getByRole('button',{name:'Approve and send to Printful'}).count(),0);
await page.getByRole('button',{name:'Enlarge Personalized front'}).first().click();
await page.getByRole('dialog').waitFor();
assert.deepEqual(await page.getByRole('dialog').locator('dd').allTextContents(),['Black','2XL']);
assert.equal(await page.getByRole('dialog').locator('.print-view').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 21, 21)');
await page.keyboard.press('Escape');
await page.getByText('See placement on the shirt',{exact:true}).click();
await page.getByRole('button',{name:'Retry garment preview'}).click();
await page.getByText(/These previews use Printful/).waitFor();
assert.equal(await page.locator('.garment-layout .fulfillment-proofs').count(),2);
await page.getByText('See placement on the shirt',{exact:true}).click();
await page.getByRole('button',{name:'Retry estimate'}).click();
await page.getByText('Printful is calculating the cost. Your order is on hold.').waitFor();
assert.equal(await page.getByRole('button',{name:'Approve and send to Printful'}).count(),0);
await page.getByText('Maximum Printful charge to approve').waitFor();
assert.equal(await page.locator('.fulfillment-proofs:visible img').count(),4);
assert.equal(await page.locator('address').innerText().then(s=>s.includes('78701')),true);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await page.getByRole('button',{name:'Keep on hold'}).click();
await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
await page.waitForFunction(()=>new URL(location.href).searchParams.get('from')==='2026-03-08');
await page.clock.setFixedTime(new Date());
await page.getByRole('button',{name:'Reset filters'}).click();
await page.waitForFunction(()=>!new URL(location.href).searchParams.has('from'));
assert.equal(deskActions.filter(a=>a.action==='approve_printful').length,0);
assert.deepEqual(deskActions.filter(a=>a.estimate_ticket).map(a=>a.estimate_ticket),[{id:'ticket'}]);
await page.setViewportSize({width:1280,height:850});
await page.getByRole('button',{name:'Review for Printful'}).click();
await page.getByRole('button',{name:'Approve and send to Printful'}).click();
await page.getByRole('status').filter({hasText:'cost increased'}).waitFor();
await page.getByRole('button',{name:'Review for Printful'}).click();
await page.getByText('Approval authorizes Printful to charge up to $39.75 and print this order.').waitFor();
await page.getByRole('button',{name:'Approve and send to Printful'}).click();
await page.getByText(/pending · Printful order #4321/).waitFor();
assert.equal(await page.getByRole('button',{name:'Approve and send to Printful'}).count(),0);
await page.getByRole('button',{name:'Refresh Printful status'}).click();
await page.getByRole('status').filter({hasText:'Printful status refreshed'}).waitFor();
queue.printful_submissions.state='needs_attention';queue.printful_submissions.provider_status='failed';
queue.fulfillment_status='unfulfilled';
await page.reload();
await page.getByRole('link',{name:'Open Printful order',exact:true}).waitFor();
const failedCard=page.locator('section.card').filter({has:page.getByRole('heading',{name:'Order #42',exact:true})});
await failedCard.getByText('Printful error history',{exact:true}).click();
await failedCard.getByText('Print file unavailable.',{exact:true}).waitFor();
assert.match(await failedCard.innerText(),/HTTP 400.*BadRequest/);
assert.match(await failedCard.innerText(),/Request ID demo-request/);
assert.equal(await failedCard.getByRole('button',{name:'Approve and send to Printful'}).count(),0);
await page.setViewportSize({width:360,height:800});
await failedCard.getByRole('button',{name:'Retry submission'}).click();
await failedCard.getByRole('button',{name:'Approve and retry'}).waitFor();
assert.match(await failedCard.innerText(),/retry order #4321 and charge up to \$39\.75/);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await failedCard.getByRole('button',{name:'Close retry review'}).click();
assert.equal(deskActions.filter(a=>a.action==='approve_printful_retry').length,0);
await failedCard.getByRole('button',{name:'Retry submission'}).click();
assert.equal(await failedCard.getByRole('button',{name:'Approve and retry'}).isDisabled(),true);
await failedCard.getByLabel('I approve an estimated loss of $3.25 on this order.').check();
await failedCard.getByRole('button',{name:'Approve and retry'}).click();
await page.getByText('Printful accepted the retry for order #4321.',{exact:true}).waitFor();
assert.equal(deskActions.filter(a=>a.action==='approve_printful_retry').length,1);
assert.equal(await page.getByRole('button',{name:'Retry submission'}).count(),0);



const pack={id:shirt,carrier:'UPS',tracking_number:'TEST123',shipped_at:'2026-12-12T12:00Z'};
let deliveries=0;
await context.route('**/api/fulfillment',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{orders:[{...queue,fulfillment_status:deliveries?'delivered':'shipped',shipments:[pack]}]}});
  assert.deepEqual(route.request().postDataJSON(),{order_id:order,action:'confirm_delivery',shipment_id:shirt,tracking:'TEST123',confirmed:true});
  deliveries++;pack.delivered_at=new Date().toISOString();
  return route.fulfill({json:{state:'delivered'}});
});
await page.setViewportSize({width:390,height:844});
await page.goto('http://127.0.0.1:4179/fulfillment.html');
await page.getByText('Record verified delivery').click();
const deliver=page.getByRole('button',{name:'Confirm package delivery'});
assert.ok(await deliver.isDisabled());
await page.getByLabel(/I verified delivery/).check();
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
await deliver.press('Enter');
await page.getByText('All packages delivered for order #42.').waitFor();
assert.equal(deliveries,1);assert.equal(await deliver.count(),0);
let released=false;
const requested='2026-11-30T15:00:00Z';
await context.route('**/api/fulfillment',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{orders:released?[]:[{...queue,printful_submissions:null,payment_status:'pending',fulfillment_status:'unfulfilled',interrupted_checkout:true}]}});
  const data=route.request().postDataJSON();
  if(data.action==='inspect_payment')return route.fulfill({json:{state:'verify',generation:2,requested}});
  assert.deepEqual(data,{order_id:order,action:'release_missing_checkout',confirmed:true,generation:2,requested});
  released=true;return route.fulfill({json:{state:'released'}});
});
await page.goto('http://127.0.0.1:4179/fulfillment.html');
await page.getByRole('button',{name:'Check Stripe payment'}).click();
const release=page.getByRole('button',{name:'Release unpaid reservation'});
await release.waitFor();assert.ok(await release.isDisabled());
await page.getByLabel(/I checked Stripe/).check();
await release.click();await page.getByText(/Unpaid reservation released/).waitFor();
assert.equal(released,true);
let cancelled=false,cancellationAttempts=0;
await context.route('**/api/fulfillment',async route=>{
  if(route.request().method()==='GET')return route.fulfill({json:{orders:cancelled?[]:[{...queue,payment_status:'paid',fulfillment_status:'unfulfilled'}],cancellations:[]}});
  const data=route.request().postDataJSON();
  if(data.action==='review_cancellation')return route.fulfill({json:{order_number:42,currency:'USD',paid_minor:5598,refunded_minor:500,refund_minor:5098,credit_minor:300}});
  assert.equal(data.action,'cancel_refund');assert.equal(data.refund_minor,5098);assert.equal(data.confirmed,true);assert.equal(data.reason,'Customer changed plans');
  if(++cancellationAttempts===1)return route.fulfill({status:503,json:{error:'The refund is being checked. Please retry.'}});
  cancelled=true;return route.fulfill({json:{state:'complete'}});
});
await page.goto('http://127.0.0.1:4179/fulfillment.html');
await page.getByRole('button',{name:'Cancel and refund',exact:true}).click();
await page.getByRole('heading',{name:'Cancel order #42'}).waitFor();
await page.getByText('Refund to original payment method $50.98',{exact:true}).waitFor();
await page.getByLabel('Reason for cancellation').fill('Customer changed plans');
await page.getByRole('button',{name:'Cancel order and refund $50.98',exact:true}).click();
assert.equal(cancellationAttempts,0);
await page.getByLabel('I confirm cancellation and the refund shown above.').check();
await page.getByRole('button',{name:'Cancel order and refund $50.98',exact:true}).click();
await page.getByText('The refund is being checked. Please retry.',{exact:true}).waitFor();
await page.getByRole('button',{name:'Cancel order and refund $50.98',exact:true}).click();
await page.getByRole('status').filter({hasText:'full refund confirmed'}).waitFor();
assert.equal(cancellationAttempts,2);assert.equal(cancelled,true);
for(const [name,endpoint] of [['owner-orders','owner'],['fulfillment','fulfillment']]){
  const requests=[];
  await context.route(new RegExp('/api/'+endpoint+'(?:\\?|$)'),route=>{
    const q=new URL(route.request().url()).searchParams;
    requests.push(Object.fromEntries(q));
    const n=Number(q.get('page')||1);
    const filtered=q.has('from');
    const total=filtered?0:113;
    const orders=Array.from({length:Math.max(0,Math.min(25,total-(n-1)*25))},(_,i)=>({
      ...queue,id:'20000000-0000-4000-8000-'+String((n-1)*25+i+1).padStart(12,'0'),
      order_number:(n-1)*25+i+1,total_minor:3398,currency:'USD',created_at:'2026-03-09T04:30:00Z'
    }));
    return route.fulfill({json:{...(name==='owner-orders'&&!q.has('list')?body:{}),orders,pagination:{page:n,pages:Math.max(1,Math.ceil(total/25)),page_size:25,total}}});
  });
  await page.goto('http://127.0.0.1:4179/'+name+'.html');
  const filters=page.getByRole('form',{name:'Filter orders'});
  const pages=page.getByRole('form',{name:'Order pages'});
  await pages.getByRole('button',{name:'Next'}).click();
  await page.getByText('Showing 26–50 of 113 orders.',{exact:false}).waitFor();
  await pages.locator('input').fill('5');await pages.getByRole('button',{name:'Go',exact:true}).click();
  await page.getByText('Showing 101–113 of 113 orders.',{exact:false}).waitFor();
  assert.equal(await pages.getByRole('button',{name:'Next'}).isDisabled(),true);
  await page.reload();await page.getByText('Showing 101–113 of 113 orders.',{exact:false}).waitFor();
  await filters.locator('[name=from]').fill('2026-03-01');await filters.locator('[name=to]').fill('2026-03-15');
  await filters.locator('[name=production]').selectOption('produced');
  await filters.locator('[name=payment]').selectOption('refunded');
  await page.waitForFunction(()=>new URL(location.href).searchParams.get('payment')==='refunded');
  assert.equal(await filters.getByRole('button',{name:'Apply filters'}).count(),0);
  await page.getByText('No orders match these filters.',{exact:false}).waitFor();
  assert.equal(requests.at(-1).production,'produced');assert.equal(requests.at(-1).payment,'refunded');
  assert.ok(!requests.at(-1).page);assert.equal(await pages.isVisible(),false);
  await filters.getByRole('button',{name:'Reset filters'}).click();await pages.waitFor();
  assert.equal(await filters.locator('[name=payment]').inputValue(),name==='owner-orders'?'all':'paid');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}

const signedOut=await browser.newContext();
const emailPage=await signedOut.newPage();
const emailPath='/fulfillment.html?payment=all&production=all#'+order;
await emailPage.goto('http://127.0.0.1:4179'+emailPath);
await emailPage.waitForURL(url=>url.pathname==='/signin.html');
assert.equal(new URL(emailPage.url()).searchParams.get('next'),emailPath);
await signedOut.close();
assert.deepEqual(errors,[]);
console.log('PASS Fulfillment desk proofs, hold, price reapproval, submission, and tracking on mobile and desktop');
}finally{await browser.close();server.close();}
