import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{try{let p=new URL(req.url,'http://localhost').pathname;if(p==='/')p='/index.html';if(p.startsWith('/gift/'))p='/gift.html';const target=path.resolve('dist','.'+p);if(!target.startsWith(path.resolve('dist')+path.sep))throw Error();res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':p.endsWith('.png')?'image/png':'text/html');res.end(await readFile(target));}catch{res.statusCode=404;res.end();}});
await new Promise(r=>server.listen(4188,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
try{
 const context=await browser.newContext();const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const user={id:id(1),email:'test@example.invalid',aud:'authenticated',role:'authenticated',is_anonymous:false,app_metadata:{},user_metadata:{}};
 const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';
 await context.addInitScript(({user,jwt})=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify({access_token:jwt,refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user})),{user,jwt});
 let design={id:id(3),revision_number:1,line1:'My own words',line2:'Made for me',font_key:'modern',icon_key:'soccer',shirt_color:'black',accent_color:'#22b8ff'},giftChoice,checkoutBody;
 const variants=[];
 for(const product of [71,12,438])for(const color of ['black','red','royal','forest-green','sport-grey'])for(const size of ['M','5XL'])variants.push({id:id(100+variants.length),sku:'PF-'+product+'-'+color+'-'+size,product_name:'Test garment '+product,provider_product_id:product,color_key:color,size_key:size,price_minor:(product===71?2799:2599)+(size==='5XL'?800:0),currency:'USD',active:true,measurements:{'Chest width (in)':size==='M'?20:32,'Length (in)':size==='M'?29:36},fit_notes:'Test fit',fulfillment_provider:'Printful',provider_variant_id:String(1000+variants.length)});
 await context.route('https://fonts.googleapis.com/**',r=>r.abort());
 await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',async r=>{
   const req=r.request(),u=new URL(req.url()),name=u.pathname.split('/').pop();let body=[];
   if(name==='user')body=user;
   else if(name==='profiles')body={id:id(2),full_name:'Test Human'};
   else if(name==='product_variants')body=variants;
   else if(name==='save_design'){design={...req.postDataJSON().p_design,id:id(3),design_id:id(4),revision_number:1};body={revision_id:id(3),design_id:id(4),revision_number:1};}
   else if(name==='designs')body={id:id(4),name:'My shirt'};
   else if(name==='design_revisions')body=req.headers().accept?.includes('object')?design:[design];
   else if(name==='read_gift')body={message:'Choose a shirt',status:'invited'};
   else if(name==='list_my_designs')body=[{id:id(4),name:'My shirt',revision:design}];
   else if(name==='gift_reply'){giftChoice=req.postDataJSON();body=null;}
   await r.fulfill({json:body});
 });
 await context.route('**/api/occasions*',r=>r.fulfill({json:{occasions:[]}}));
 const stockRequests=[];
 await context.route('**/api/shirt-stock*',r=>{
   const selected=new URL(r.request().url()).searchParams.get('variant');
   stockRequests.push(selected);
   return r.fulfill({json:{stock:Object.fromEntries(variants.map(v=>[v.id,v.id===selected?'available':'unchecked']))}});
 });
 await context.route('**/api/shop-status',r=>r.fulfill({json:{ordering_open:true,shipping_minor:599}}));
 await context.route('**/api/owner-access',r=>r.fulfill({json:{owner:true}}));
 await context.route('**/api/owner?*',r=>r.fulfill({json:{readiness:{database:true},variants}}));
 await context.route('**/api/checkout',r=>{checkoutBody=r.request().postDataJSON();return r.fulfill({status:503,json:{error:'Test checkout stopped before payment'}});});
 for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:950});await page.goto('http://127.0.0.1:4188/');
   await page.waitForFunction(()=>document.querySelector('#shirt-style option').textContent.includes('from'));
   await page.locator('#shopping-help').getByText(/U.S. shipping is \$5\.99 per order/).waitFor({state:'attached'});
   assert.equal(await page.locator('.shipping-included:visible').count(),0);
   await page.locator('.garment-card').filter({hasText:'The Soft Everyday'}).click();await page.locator('#shirts [data-color="sport-grey"]').click();
   await page.locator('#shirt-size').selectOption('5XL');await page.locator('#l1').fill('My own words');
   assert.match(await page.locator('#preview-price').innerText(),/33\.99/);
   assert.equal(await page.locator('#shirts [data-color="sport-grey"]').getAttribute('aria-pressed'),'true');
   assert.equal(await page.locator('#shirt-color-selection').innerText(),'Sport Grey');
   if(width<=800){
     await page.locator('#mobile-preview').waitFor();
     assert.match(await page.locator('#mobile-price').innerText(),/33\.99/);
     await page.locator('#expand-preview').click();await page.locator('#expanded-preview[open]').waitFor();
     await page.locator('#expanded-return').click();assert.equal(await page.locator('#expanded-preview').isVisible(),false);
     assert.equal(await page.locator('#shirt-size').inputValue(),'5XL');
   }else assert.equal(await page.locator('#mobile-preview').isVisible(),false);
   await page.waitForFunction(()=>document.querySelector('.tee').dataset.mockupKind==='model'&&document.getElementById('shirtPhoto').src.endsWith('/assets/garments/sport-grey-front.png'));
   assert.equal(await page.locator('#shirt-style').inputValue(),'12');
   await page.locator('#backBtn').click();await page.waitForFunction(()=>document.querySelector('.tee').dataset.mockupKind==='model');
   await page.locator('#garment-view').click();assert.equal(await page.locator('.tee').getAttribute('data-mockup-kind'),'garment');
   assert.ok((await page.locator('#shirtPhoto').getAttribute('src')).startsWith('data:image/svg+xml'));
   await page.locator('#model-view').click();await page.locator('#frontBtn').click();await page.waitForFunction(()=>document.querySelector('.tee').dataset.mockupKind==='model');
   assert.equal(await page.locator('#l1').inputValue(),'My own words');
   for(const color of ['red','royal','forest-green','sport-grey']){
   await page.locator('#shirts [data-color="'+color+'"]').click();
   for(const side of ['front','back']){
     await page.locator('#'+side+'Btn').click();
     await page.waitForFunction(({color,side})=>document.getElementById('shirtPhoto').src.endsWith('/assets/garments/'+color+'-'+side+'.png'),{color,side});
     const [r,g,b]=await page.locator('#shirtPhoto').evaluate(async image=>{
       await image.decode();
       const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
       const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
       return Array.from(ctx.getImageData(192,240,1,1).data);
     });
     assert.ok(color==='red'?r>3*g&&r>3*b:color==='royal'?b>1.5*g&&b>2*r:color==='forest-green'?g>1.4*r&&g>1.3*b:Math.max(r,g,b)-Math.min(r,g,b)<16&&r>100,'Selected '+color+' garment must match its color on '+side);
   }
   }
   await page.locator('#shirts [data-color="sport-grey"]').click();
   await page.locator('#frontBtn').click();
   await page.waitForFunction(()=>document.getElementById('shirtPhoto').src.endsWith('/assets/garments/sport-grey-front.png'));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.locator('#garment-choices').scrollIntoViewIfNeeded();await page.screenshot({path:'../garment-'+width+'.png'});
 }
 let previewBody;
 await context.route('**/api/generate-preview',async route=>{
   previewBody=route.request().postDataJSON();
   const png=await readFile('shirt-black-front.png');
   await route.fulfill({json:{image:'data:image\/png;base64,'+png.toString('base64')}});
 });
 await page.locator('#aiPreviewBtn').click();
 await page.waitForFunction(()=>document.getElementById('aiStatus').textContent.includes('is ready'));
 assert.equal(previewBody.shirtColor,'sport-grey');
 assert.match(previewBody.baseImageDataUrl,/^data:image\/png;base64,iVBOR/);
 await page.locator('#designView').click();
 await page.locator('#review-shirt').click();
 await page.waitForURL('**/checkout.html?**');assert.equal(new URL(page.url()).searchParams.get('style'),'12');
 await context.addInitScript(()=>{
   if(['/checkout.html','/index.html','/gift/'+('a'.repeat(32))].includes(location.pathname)){
     Object.defineProperty(window,'sessionStorage',{get(){throw new DOMException('Storage blocked','SecurityError');}});
   }
 });
 assert.equal(design.preferred_style,12);assert.equal(design.preferred_size,'5XL');
 await page.goto('http://127.0.0.1:4188/designs.html');
 await page.getByRole('link',{name:'Review and order'}).click();
 await page.getByText('Gildan 64000 Softstyle · Sport Grey · Size 5XL',{exact:true}).waitFor();
 await page.getByRole('link',{name:'Edit this design'}).click();
 await page.waitForFunction(()=>document.getElementById('shirt-size').value==='5XL');
 assert.equal(await page.locator('#shirt-style').inputValue(),'12');
 const guide=page.locator('#style-controls a[href*="sizes.html"]').first();
 await guide.click();await page.getByRole('dialog').getByRole('table').waitFor();
 assert.equal(await page.locator('#size-guide-style').inputValue(),'12');
 await page.getByRole('button',{name:'Back to my design'}).click();
 await page.locator('#l1').fill('Edited with storage blocked');
 await page.locator('#save-design').click();
 await page.getByRole('status').filter({hasText:'Design saved as version'}).waitFor();
 await page.locator('#proof-link').click();
 await page.waitForSelector('#garment-style');assert.equal(await page.locator('.exact-proof-pair img').count(),2);
 assert.equal(await page.locator('#garment-style').inputValue(),'12');
 const soft=variants.find(v=>v.provider_product_id===12&&v.color_key==='sport-grey'&&v.size_key==='5XL');assert.equal(await page.locator('#variant').inputValue(),soft.id);
 await page.locator('#confirm-proof').check();await page.locator('#garment-style').selectOption('438');assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 const classic=variants.find(v=>v.provider_product_id===438&&v.color_key==='sport-grey'&&v.size_key==='5XL');assert.equal(await page.locator('#variant').inputValue(),classic.id);
 await page.locator('#quantity').fill('2');await page.locator('#use-credit').check();
 assert.match(await page.locator('.purchase-costs').innerText(),/67\.98/);
 assert.match(await page.locator('.purchase-costs').innerText(),/73\.97/);
 assert.equal(await page.locator('.purchase-artwork .garment-pair .shirt-mockup').count(),2);
 assert.match(await page.locator('.purchase-artwork .proof-selection').innerText(),/Gildan 5000.*5XL/);
 await page.getByRole('link',{name:'Size and fit guide'}).click();
 await page.getByRole('dialog').getByRole('table').waitFor();
 assert.equal(await page.locator('#size-guide-style').inputValue(),'438');
 await page.getByRole('button',{name:'Back to checkout'}).click();
 assert.equal(await page.locator('#quantity').inputValue(),'2');assert.equal(await page.locator('#use-credit').isChecked(),true);
 assert.equal(await page.locator('#variant').inputValue(),classic.id);
 await page.locator('#confirm-proof').check();await page.getByRole('button',{name:'Continue to secure checkout'}).click();await page.getByText('Test checkout stopped before payment').waitFor();assert.equal(checkoutBody.variant_id,classic.id);assert.equal(checkoutBody.quantity,2);assert.equal(checkoutBody.displayed_price_minor,3399);assert.equal(checkoutBody.displayed_shipping_minor,599);assert.equal(checkoutBody.proof_confirmed,true);assert.equal(checkoutBody.use_credit,true);
 const initialKey=checkoutBody.request_key;
 await page.getByRole('button',{name:'Continue to secure checkout'}).click();
 await page.getByText('Test checkout stopped before payment').waitFor();
 assert.equal(checkoutBody.request_key,initialKey);
 assert.match(initialKey,/^[a-f0-9-]{36}$/);
 await page.goto('http://127.0.0.1:4188/checkout.html?revision='+id(3)+'&variant='+classic.id+'&quantity=2&credit=true');
 await page.waitForSelector('#variant');
 assert.equal(await page.locator('#garment-style').inputValue(),'438');
 assert.equal(await page.locator('#variant').inputValue(),classic.id);
 assert.equal(await page.locator('#quantity').inputValue(),'2');
 assert.equal(await page.locator('#use-credit').isChecked(),true);
 await page.goto('http://127.0.0.1:4188/gift/'+'a'.repeat(32));await page.waitForSelector('select');assert.match(await page.locator('select').innerText(),/Gildan 64000/);assert.equal(await page.locator('select').inputValue(),soft.id);
 await page.getByRole('link',{name:'Create my design'}).click();
 await page.waitForURL('**/index.html?gift=*');
 await page.waitForFunction(()=>document.querySelector('#shirt-style option')?.textContent.includes('from'));
 await page.locator('.garment-card').filter({hasText:'The Soft Everyday'}).click();
 await page.locator('#shirts [data-color="sport-grey"]').click();
 await page.locator('#shirt-size').selectOption('5XL');
 await page.locator('#l1').fill('My gift choice');
 await page.locator('#review-shirt').click();
 await page.getByRole('button',{name:'Save & review my gift'}).press('Enter');
 await page.waitForURL('**/gift/**?revision='+id(3));
 await page.locator('select').waitFor();
 assert.equal(await page.locator('select').inputValue(),soft.id);
 assert.equal(giftChoice,undefined);assert.equal(checkoutBody.request_key,initialKey);
 await page.locator('select').selectOption(soft.id);await page.getByRole('button',{name:'Share this choice with the giver'}).click();assert.equal(giftChoice.p_variant,soft.id);
 await page.goto('http://127.0.0.1:4188/owner-products.html');await page.locator('#catalog-style').selectOption('12');await page.locator('#catalog-search').fill('5XL');await page.locator('#catalog-count').filter({hasText:/5 variants/}).waitFor();assert.match(await page.locator('#catalog-count').innerText(),/5 variants/);await page.getByRole('button',{name:'Edit product'}).first().click();assert.equal(await page.locator('#product-style').inputValue(),'12');
 // The saved Softstyle is no longer sold in this color. A replacement requires a choice.
 await context.route('**/rest/v1/product_variants?*',route=>route.fulfill({json:variants.filter(v=>v.provider_product_id!==12)}));
 await page.goto('http://127.0.0.1:4188/checkout.html?revision='+id(3));
 await page.locator('#garment-style').waitFor();
 await page.getByRole('status').filter({hasText:'Gildan 64000 Softstyle · Sport Grey · Size 5XL is currently unavailable'}).waitFor();
 assert.equal(await page.locator('#garment-style').inputValue(),'');
 assert.equal(await page.locator('#variant').inputValue(),'');
 await page.locator('#garment-style').selectOption('438');
 assert.equal(await page.locator('#variant').inputValue(),classic.id);
 // Applying a fit and saving another color must not overwrite the design,
 // carry forward approval, discard the selected quantity or unlock a gift.
 await page.goto('http://127.0.0.1:4188/checkout.html?revision='+id(3)+'&surprise=1&size=M&style=438');
 await page.locator('#garment-style').waitFor();
 await page.locator('#quantity').fill('2');await page.locator('#use-credit').check();
 await page.locator('#confirm-proof').check();
 await page.getByRole('link',{name:'Size and fit guide'}).click();
 await page.locator('.fit-measures input').first().fill('32');await page.locator('.fit-measures input').last().fill('36');
 await page.getByRole('button',{name:'Use The Classic · 5XL'}).click();
 assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 assert.equal(await page.locator('#garment-style').inputValue(),'438');
 await page.locator('.checkout-colors summary').click();
 const req=page.waitForRequest(r=>r.url().includes('save_design'));
 await page.getByRole('button',{name:/Save in Red/}).click();
 const copyRequest=(await req).postDataJSON();
 assert.equal(copyRequest.p_design_id,null);assert.equal(copyRequest.p_design.shirt_color,'red');
 assert.equal(copyRequest.p_design.preferred_style,438);assert.equal(copyRequest.p_design.preferred_size,'5XL');
 await page.waitForURL('**/checkout.html?**credit=true');await page.locator('.gift-instructions').waitFor();
 assert.equal(await page.locator('#quantity').inputValue(),'2');
 assert.equal(await page.locator('#use-credit').isChecked(),true);assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 await page.setViewportSize({width:320,height:660});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.goto('http://127.0.0.1:4188/checkout.html?revision='+id(3)+'&gift='+'a'.repeat(32)+'&variant='+variants.find(v=>v.provider_product_id===438&&v.color_key==='red'&&v.size_key==='5XL').id);
 await page.locator('#variant').waitFor();
 assert.equal(await page.locator('#variant').isDisabled(),true);
 assert.equal(stockRequests.at(-1),new URL(page.url()).searchParams.get('variant'));
 assert.ok(stockRequests.includes(soft.id));
 assert.equal(await page.locator('.checkout-colors').count(),0);
 await page.getByRole('link',{name:'Size and fit guide'}).click();
 await page.locator('.fit-measures input').first().fill('20');await page.locator('.fit-measures input').last().fill('29');
 assert.equal(await page.locator('.fit-result button').count(),0);
 assert.deepEqual(errors,[]);console.log('PASS: desktop/mobile style selection, readable new colors, 5XL, exact style through proof/checkout, gift variant, owner catalog filters; no real payments or orders.');
}finally{await browser.close();server.close();}
