import {tmpdir} from 'node:os';
import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{try{let file=new URL(req.url,'http://localhost').pathname;if(/^\/s\//.test(file))file='/shirt.html';if(/^\/d\//.test(file))file='/share.html';if(/^\/gift\//.test(file))file='/gift.html';if(file==='/')file='/index.html';const target=path.resolve('dist','.'+file);if(!target.startsWith(path.resolve('dist')+path.sep))throw new Error();const data=await readFile(target);res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');res.end(data);}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(4189,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const uid='00000000-0000-4000-8000-000000000041';const profile='10000000-0000-4000-8000-000000000041';const revision='20000000-0000-4000-8000-000000000041';const variantUuid='30000000-0000-4000-8000-000000000041';const order='40000000-0000-4000-8000-000000000041';const shirt='50000000-0000-4000-8000-000000000041';const token='a'.repeat(32);const user={id:uid,email:'test@example.invalid',aud:'authenticated',is_anonymous:false,role:'authenticated',app_metadata:{},user_metadata:{}};const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';const session={access_token:jwt,refresh_token:'test',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user};await context.addInitScript(({session})=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),{session});



await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({json:{auth_user_id:uid}}));
const id=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
const variants=Array.from({length:61},(_,i)=>({id:id(i+1),sku:'SKU'+String(i+1).padStart(3,'0'),product_name:'Softstyle',provider_product_id:12,color_key:'navy',size_key:'M',price_minor:2599,currency:'USD',active:true}));
const allOrders=variants.map((v,i)=>({id:v.id,order_number:i+1,payment_status:'paid',fulfillment_status:'unfulfilled',total_minor:2599,currency:'USD',net_revenue:2599,gross_profit:null,gross_margin_percent:null}));
let orderQueries=[],failOrders=false;
await context.route(/\/api\/owner(?:\?|$)/,async r=>{
 const q=new URL(r.request().url()).searchParams;
 assert.equal(r.request().method(),'GET');
 if(q.get('view')==='products')return r.fulfill({json:{readiness:{database:true},variants}});
 if(q.get('list')==='occasions')return r.fulfill({json:{occasions:[]}});
 orderQueries.push(Object.fromEntries(q));
 if(failOrders)return r.fulfill({status:503,json:{error:'Temporary list outage'}});
 const matches=q.has('number')?allOrders.filter(o=>String(o.order_number)===q.get('number')):allOrders;
 const total=q.get('payment')==='refunded'?0:matches.length,pg=Math.min(Number(q.get('page')||1),Math.max(1,Math.ceil(total/25)));
 if(q.get('payment')==='paid')await new Promise(resolve=>setTimeout(resolve,500));
 return r.fulfill({json:{orders:matches.slice((pg-1)*25,Math.min(pg*25,total)),pagination:{total,page:pg,pages:Math.max(1,Math.ceil(total/25)),page_size:25}}});
});
const pager=name=>page.getByRole('form',{name});
const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
await page.goto('http://127.0.0.1:4189/owner-products.html');
await page.getByText('Showing 1–25 of 61 variants.',{exact:false}).waitFor();
assert.equal(await page.locator('#products article').count(),25);
await pager('Product pages').getByRole('button',{name:'Next'}).click();
await page.getByText('Showing 26–50 of 61 variants.',{exact:false}).waitFor();
await page.reload();await page.getByText('Showing 26–50 of 61 variants.',{exact:false}).waitFor();
await page.locator('#catalog-search').fill('SKU061');
await page.getByText('Showing 1–1 of 1 variants.',{exact:false}).waitFor();
assert.equal(await page.locator('#catalog-search').evaluate(e=>document.activeElement===e),true);
assert.equal(await page.locator('#products article').count(),1);
assert.equal(await pager('Product pages').isVisible(),false);
await page.locator('#catalog-search').fill('nothing');
await page.getByText('No variants match these filters.',{exact:false}).waitFor();
await page.getByRole('button',{name:'Reset filters'}).click();
await page.getByText('Showing 1–25 of 61 variants.',{exact:false}).waitFor();
await pager('Product pages').getByRole('spinbutton').fill('3');
await pager('Product pages').getByRole('button',{name:'Go',exact:true}).click();
await page.getByText('Showing 51–61 of 61 variants.',{exact:false}).waitFor();
assert.equal(await page.locator('#products article').count(),11);
for(const width of [320,390,1280]){await page.setViewportSize({width,height:850});await noOverflow();}

await page.goto('http://127.0.0.1:4189/owner-orders.html');
await pager('Order pages').getByRole('button',{name:'Next'}).click();
await page.getByText('Showing 26–50 of 61 orders.',{exact:false}).waitFor();
const filters=page.getByRole('form',{name:'Filter orders'});
const lookup=filters.getByLabel('Find order by number');
allOrders[60].paid_at=new Date(Date.now()-26*3600000).toISOString();
await lookup.fill('Order #61');
await page.getByText('Showing order #61.',{exact:true}).waitFor();
assert.equal(await page.locator('#owner-orders article').count(),1);
await page.getByRole('heading',{name:'Order #61',exact:true}).waitFor();
assert.match(await page.locator('.order-age.attention').innerText(),/Paid 1d 2h ago/);
assert.equal(await lookup.evaluate(el=>el===document.activeElement),true);
assert.equal(await filters.locator('[name=payment]').isDisabled(),true);
assert.equal(new URL(page.url()).searchParams.get('page'),null);
assert.equal(new URL(page.url()).searchParams.get('number'),'61');
await page.reload();await page.getByText('Showing order #61.',{exact:true}).waitFor();
assert.equal(await lookup.inputValue(),'61');
await lookup.fill('abc');await page.getByText('Enter an order number, such as #1234.').waitFor();
assert.equal(await page.locator('#owner-orders').evaluate(el=>el.inert),true);
await lookup.fill('#400');
await page.getByText('No order found for #400.',{exact:true}).waitFor();
await lookup.press('Escape');
await page.getByText('Showing 1–25 of 61 orders.',{exact:false}).waitFor();
for(const [label,days] of [['Today',1],['Yesterday',1],['Last 7 days',7],['Last 30 days',30]]){
 const quick=filters.getByRole('button',{name:label,exact:true});
 await quick.click();
 const from=await filters.locator('[name=from]').inputValue(),to=await filters.locator('[name=to]').inputValue();
 assert.equal((Date.parse(to)-Date.parse(from))/86400000+1,days);
 assert.equal(await quick.getAttribute('aria-pressed'),'true');
 await page.waitForFunction(({from,to})=>{const q=new URL(location.href).searchParams;return q.get('from')===from&&q.get('to')===to;},{from,to});
}
const range=await filters.locator('[name=from]').inputValue();
await lookup.fill('#59');
await page.getByText('Showing order #59.',{exact:true}).waitFor();
assert.equal(orderQueries.at(-1).from,undefined);
await filters.getByRole('button',{name:'Clear search'}).click();
await page.getByText('Showing 1–25 of 61 orders.',{exact:false}).waitFor();
assert.equal(orderQueries.at(-1).from,range);
for(const width of [320,390,1280]){await page.setViewportSize({width,height:850});await noOverflow();}
await filters.getByRole('button',{name:'Reset filters'}).click();
await page.waitForFunction(()=>!new URL(location.href).searchParams.has('from'));
await filters.locator('[name=payment]').selectOption('paid');
await filters.locator('[name=payment]').selectOption('refunded');
await page.getByText('No orders match these filters.',{exact:false}).waitFor();
await page.waitForTimeout(600);
assert.match(await page.locator('.owner-list-summary').innerText(),/No orders/);
assert.equal(await filters.locator('[name=payment]').inputValue(),'refunded');
assert.equal(new URL(page.url()).searchParams.get('page'),null);
await filters.locator('[name=from]').fill('2026-12-03');
await filters.locator('[name=to]').fill('2026-12-01');
await page.getByText('Choose an end date on or after the start date.',{exact:true}).waitFor();
const count=orderQueries.length;await page.waitForTimeout(300);assert.equal(orderQueries.length,count);
await filters.locator('[name=to]').fill('2026-12-04');
await page.waitForFunction(()=>new URL(location.href).searchParams.get('to')==='2026-12-04');
failOrders=true;
await filters.getByRole('button',{name:'Reset filters'}).click();
await page.locator('.owner-list-summary').getByRole('button',{name:'Retry'}).waitFor();
failOrders=false;
await page.locator('.owner-list-summary').getByRole('button',{name:'Retry'}).click();
await page.getByText('Showing 1–25 of 61 orders.',{exact:false}).waitFor();

const entries=variants.slice(0,53).map((v,i)=>({id:v.id,category:'opex_software',amount_minor:100,basis:'actual',occurred_on:'2026-12-01',note:'Entry '+(i+1),reversed:true}));
let financeQueries=[];
await context.route('**/api/finance**',r=>{
 const q=new URL(r.request().url()).searchParams;financeQueries.push(Object.fromEntries(q));
 const offset=Number(q.get('offset')||0),empty=q.get('from')==='2026-12-03';
 return r.fulfill({json:{orders:empty?[]:allOrders.slice(offset,offset+25),entries:empty?[]:entries.slice(offset,offset+25),entry_count:empty?0:53,credit_liability:0,summary:{order_count:empty?0:61,net_revenue:100,refunds_excluding_tax:0,recorded_cogs:0,recorded_fees:0,gross_profit:null,gross_margin_percent:null,contribution:null,operating_expenses:0,after_expenses:null,net_customer_tax:0,missing_cogs:61,missing_fees:61,estimated_refunds:0}}});
});
await page.goto('http://127.0.0.1:4189/finances.html');
await page.getByText('Showing 1–25 of 61 orders.',{exact:true}).waitFor();
await pager('Entry pages').getByRole('button',{name:'Next'}).click();
await page.getByText('Showing 26–50 of 53 entries.',{exact:true}).waitFor();
assert.equal(await page.locator('#financial-orders article').count(),25);
await pager('Order pages').getByRole('button',{name:'Next'}).click();
await page.getByText('Showing 26–50 of 61 orders.',{exact:true}).waitFor();
await page.locator('#from').fill('2026-12-03');await page.locator('#to').fill('2026-12-04');
await page.getByText('No orders match these filters.',{exact:true}).waitFor();
await page.getByText('No entries match these filters.',{exact:true}).waitFor();
assert.equal(financeQueries.at(-1).offset,'0');assert.equal(financeQueries.at(-1).page_size,'25');
await page.getByRole('button',{name:'Reset filters'}).click();
await page.getByText('Showing 1–25 of 53 entries.',{exact:true}).waitFor();
for(const width of [320,390,1280]){await page.setViewportSize({width,height:850});await noOverflow();}

const occasions=variants.map((v,i)=>({id:v.id,name:'Holiday '+(i+1),slug:'holiday-'+(i+1),status:i%2?'draft':'published',description:'',event_date:null}));
await context.route('**/api/occasions?manage=1',r=>r.fulfill({json:{occasions,sales:[]}}));
await page.goto('http://127.0.0.1:4189/owner-occasions.html');
await page.getByText('Showing 1–25 of 61 occasions.',{exact:true}).waitFor();
await pager('Occasion pages').getByRole('button',{name:'Next'}).click();
await page.getByText('Showing 26–50 of 61 occasions.',{exact:true}).waitFor();
await page.getByRole('form',{name:'Filter occasions'}).getByRole('combobox').selectOption('draft');
await page.getByText('Showing 1–25 of 30 occasions.',{exact:true}).waitFor();
await page.getByRole('form',{name:'Filter occasions'}).getByRole('searchbox').fill('Holiday 60');
await page.getByText('Showing 1–1 of 1 occasions.',{exact:true}).waitFor();
assert.equal(await page.locator('#occasion-list article').count(),1);
assert.deepEqual(errors,[]);
console.log('PASS shared owner filters: immediate changes, debounce focus, stale requests, retry, dates, URL restore, 25-row pages and responsive layouts');
}finally{await browser.close();server.close();}
