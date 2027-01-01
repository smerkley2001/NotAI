import {iconGroup} from '../src/icons-svg.js';
import {tmpdir} from 'node:os';import {createServer} from 'node:http';import {readFile} from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {chromium} from 'playwright';
const server=createServer(async(req,res)=>{try{let file=new URL(req.url,'http://localhost').pathname;if(/^\/s\//.test(file))file='/shirt.html';if(/^\/d\//.test(file))file='/share.html';if(/^\/gift\//.test(file))file='/gift.html';if(file==='/')file='/index.html';const target=path.resolve('dist','.'+file);if(!target.startsWith(path.resolve('dist')+path.sep))throw new Error();const data=await readFile(target);res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'text/html');res.end(data);}catch{res.statusCode=404;res.end();}});await new Promise(r=>server.listen(4175,'127.0.0.1',r));const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{const context=await browser.newContext({viewport:{width:390,height:844}});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));const uid='00000000-0000-4000-8000-000000000041';const profile='10000000-0000-4000-8000-000000000041';const revision='20000000-0000-4000-8000-000000000041';const variant='30000000-0000-4000-8000-000000000041';const order='40000000-0000-4000-8000-000000000041';const shirt='50000000-0000-4000-8000-000000000041';const token='a'.repeat(32);const user={id:uid,email:'test@example.invalid',aud:'authenticated',is_anonymous:false,role:'authenticated',app_metadata:{},user_metadata:{}};const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:uid,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';const session={access_token:jwt,refresh_token:'test',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,user};await context.addInitScript(({session})=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),{session});
 const design={id:revision,line1:'A real human',line2:'who loves soccer',font_key:'modern',icon_key:'soccer',shirt_color:'black',accent_color:'#111111',revision_number:3,created_at:new Date().toISOString()};let lastScan=null;let settings=null;let gifted=false;let checkoutRequest=null;let handoffOffline=false;let revisionColor='black',savedCopy=null,saveUnavailable=false,catalogEmpty=false;
 const alternateRevision='20000000-0000-4000-8000-000000000042';
 const largeVariant='30000000-0000-4000-8000-000000000042';
 const smallVariant='30000000-0000-4000-8000-000000000043';
 const catalog=[['2XL',largeVariant,26],['M',variant,20],['XS',smallVariant,16.5]].map(([size,id,width])=>({
   id,product_name:'Test shirt',color_key:'black',size_key:size,price_minor:2799,currency:'USD',
   measurements:{'Chest width (in)':width},fit_notes:'Test fit'
 }));
 await context.route('https://fonts.googleapis.com/**',r=>r.abort());await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',async route=>{const req=route.request();const u=new URL(req.url());const name=u.pathname.split('/').pop();let body=[];if(name==='user')body=user;else if(name==='profiles')body={id:profile,full_name:'Test Human',archived_at:null};else if(name==='read_share')body={design,version:3};else if(name==='read_shirt')body={handle:null,story:'Soccer makes my day.',design};else if(name==='read_gift')body={message:'Pick your favorite!',status:'invited'};else if(name==='remember_my_shirt'){lastScan=req.postDataJSON().p_state;body=null;}else if(name==='network_branch'){const branch=req.postDataJSON().p_branch;
   if(!branch)body={inspired_by:{handle:'first_human'},children:[{handle:null,branch:null},{handle:'another_human',branch:shirt}],next:null};
   else if(branch===shirt)body={children:[{handle:'third_human',branch:'third'}],next:null};
   else if(branch==='third')body={children:[{handle:'fourth_human',branch:'fourth'}],next:null};
   else body={children:[{handle:'fifth_human',branch:null}],next:null};}else if(name==='my_referrals')body=[{status:'qualified',reward_minor:300,currency:'USD',created_at:design.created_at}];else if(name==='gift_submissions')body=[];else if(name==='gift_invite')body=token;else if(name==='gift_reply'){gifted=true;body=null;}else if(name==='share_design')body=token;else if(name==='list_my_designs')body=[{id:revision,name:'My favorite',revision:design,updated_at:design.created_at}];else if(name==='design_revisions'){
   const row=u.searchParams.get('id')==='eq.'+alternateRevision?{...savedCopy.p_design,id:alternateRevision,revision_number:1}:{...design,shirt_color:revisionColor};
   body=req.headers().accept?.includes('object')?row:[row];
 }else if(name==='save_design'){
   if(saveUnavailable)return route.fulfill({status:503,contentType:'application/json',body:'{"message":"Saving is temporarily unavailable."}'});
   savedCopy=req.postDataJSON();body={design_id:alternateRevision,revision_id:alternateRevision,revision_number:1};
 }else if(name==='designs')body={id:revision,name:'My favorite',archived_at:null};else if(name==='product_variants')body=catalogEmpty?[]:catalog;else if(name==='shirts')body=[{id:shirt,user_id:profile,wearer_id:null,unit_number:1,qr_token:token,shirt_addresses:{code:'P7KM3T6B'},qr_state:'active',story:'My story',story_public:false,design_public:false,created_at:design.created_at}];else if(name==='shirt_settings'){settings=req.postDataJSON();body=null;}else if(name==='orders')body=req.headers().accept?.includes('object')?{order_number:7,created_at:design.created_at,payment_status:'paid',fulfillment_status:'shipped',subtotal_minor:2799,shipping_minor:500,tax_minor:0,discount_minor:0,credit_minor:0,total_minor:3299,currency:'USD'}:[{id:order,order_number:7,created_at:design.created_at,payment_status:'paid',fulfillment_status:'shipped',total_minor:3299,currency:'USD'}];else if(name==='buyer_shirt_handoffs'){
   if(handoffOffline)return route.fulfill({status:503,contentType:'application/json',body:'{"message":"Unavailable"}'});
   body=[{order_item_id:shirt,unit_number:1,state:'accepted'},{order_item_id:shirt,unit_number:2,state:'pending'}];
 }else if(name==='order_items')body=[{id:shirt,revision_id:revision,quantity:2,unit_price_minor:2799,product_snapshot:{product_name:'Test shirt',color:'black',size:'M'},personalization_snapshot:design}];else if(name==='shipments')body=[{carrier:'Test carrier',tracking_number:'TRACK123',shipped_at:design.created_at}];else if(name==='design_shares')body=[{token,created_at:design.created_at,revoked_at:null}];await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});});
 await context.route('**/api/shirt-stock*',r=>r.fulfill({json:{stock:Object.fromEntries(catalog.map(v=>[v.id,'available']))}}));
 await context.route('**/api/shop-status',r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ordering_open:true,shipping_minor:0,fulfillment_note:'Made after payment.'})}));
 await context.route('**/api/checkout',async r=>{checkoutRequest=r.request().postDataJSON();await r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Ordering is not open yet.'})});});
 await page.goto('http://127.0.0.1:4175/d/'+token);await page.getByRole('button',{name:'Make my own version'}).waitFor();assert.equal(await page.locator('img.proof-art').count(),1);await page.screenshot({path:path.join(tmpdir(),'notai-shared-design-mobile.png'),fullPage:true});
 await page.goto('http://127.0.0.1:4175/s/'+token);await page.getByText('Soccer makes my day.').waitFor();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('notai-referral')).token),token);
 await page.goto('http://127.0.0.1:4175/sizes.html');
 await page.getByRole('table',{name:'Bella + Canvas 3001 garment measurements'}).waitFor();
 assert.deepEqual(await page.getByRole('rowheader').allTextContents(),['XS','M','2XL']);
 assert.equal(await page.getByText('Test fit',{exact:true}).count(),1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await context.route('**/api/growth?**',async route=>{
   const action=new URL(route.request().url()).searchParams.get('action');
   if(action==='status')return route.fulfill({json:{enabled:true}});
   if(action==='event')return route.fulfill({status:204});
   return route.fulfill({status:404});
 });
 await page.evaluate(()=>localStorage.setItem('notai-measurement-consent','yes'));
 const reviewEvent=page.waitForRequest(req=>req.url().endsWith('/api/growth?action=event')&&req.postDataJSON().event==='reviewed');
 await page.goto('http://127.0.0.1:4175/proof.html?revision='+revision+'&size=2XL');
 const reviewed=(await reviewEvent).postDataJSON();
 assert.equal(reviewed.size,'2XL');assert.equal(reviewed.color,'black');
 assert.equal(reviewed.line1,undefined);
 await page.evaluate(()=>localStorage.setItem('notai-measurement-consent','no'));
 await page.locator('.purchase-artwork .garment-pair').waitFor();
 assert.equal(await page.locator('.purchase-artwork .garment-pair .shirt-mockup').count(),2);
 await page.locator('.accent-warning').waitFor();
 assert.equal(await page.locator('.purchase-artwork .exact-proof-pair img').count(),2);
 await page.getByRole('link',{name:'Continue to checkout'}).click();
 await page.locator('.accent-warning').waitFor();
 const sizePicker=page.getByLabel('Shirt size',{exact:true});await sizePicker.waitFor();
 assert.equal(await sizePicker.inputValue(),largeVariant);
 const estimate=page.locator('.purchase-costs');
 await estimate.getByText('Included',{exact:true}).waitFor();
 assert.equal(await estimate.locator('.cost-total dd').innerText(),'$27.99');
 await page.locator('#quantity').fill('2');
 assert.equal(await estimate.locator('.cost-total dd').innerText(),'$55.98');
 assert.doesNotMatch(await estimate.innerText(),/\$0\.00|\$5\.99/);
 await page.getByText('Shipping, sizing & order questions',{exact:true}).click();
 await page.getByText(/We cover U.S. shipping/).waitFor();
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&gift='+token+'&variant='+variant);
 await estimate.getByText('Included',{exact:true}).waitFor();
 assert.equal(await estimate.locator('.cost-total dd').innerText(),'$27.99');
 assert.deepEqual(await sizePicker.locator('option').evaluateAll(opts=>opts.map(o=>o.value)),[smallVariant,variant,largeVariant]);
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&variant='+smallVariant+'&size=2XL');
 await sizePicker.waitFor();assert.equal(await sizePicker.inputValue(),smallVariant);
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&size=XL');
 await sizePicker.waitFor();assert.equal(await sizePicker.inputValue(),'');
 assert.equal(await sizePicker.evaluate(e=>e.checkValidity()),false);
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision);await page.getByLabel('Shirt size',{exact:true}).waitFor();await page.getByLabel('I have reviewed').check();await page.getByLabel('Apply available store credit').check();await page.getByRole('button',{name:'Continue to secure checkout'}).click();await page.getByRole('alert').filter({hasText:'Ordering is not open yet.'}).waitFor();assert.equal(lastScan.token,token);assert.equal(checkoutRequest.referral,undefined);assert.equal(checkoutRequest.use_credit,true);assert.equal(checkoutRequest.variant_id,variant);
 assert.equal(checkoutRequest.displayed_shipping_minor,0);
 assert.equal(checkoutRequest.displayed_price_minor,2799);
 // An old saved color gets an explicit alternative, with no replacement of the original revision.
 revisionColor='charcoal';
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&size=2XL');
 await page.getByRole('heading',{name:'Choose an available shirt color'}).waitFor();
 assert.equal(await page.getByLabel('Shirt size',{exact:true}).count(),0);
 assert.equal(savedCopy,null);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 saveUnavailable=true;await page.getByRole('button',{name:'Review in Black'}).click();
 await page.getByRole('status').filter({hasText:'Saving is temporarily unavailable.'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Review in Black'}).isEnabled(),true);
 assert.equal(savedCopy,null);
 saveUnavailable=false;await page.getByRole('button',{name:'Review in Black'}).click();
 await page.waitForURL('**/checkout.html?revision='+alternateRevision+'&size=2XL');
 await page.locator('.purchase-form').waitFor();
 assert.deepEqual(savedCopy,{p_design_id:null,p_expected_revision:0,p_name:'My black shirt',
   p_design:{line1:design.line1,line2:design.line2,font_key:design.font_key,icon_key:design.icon_key,
     shirt_color:'black',accent_color:design.accent_color,preferred_size:'2XL'}});
 await sizePicker.waitFor();assert.equal(await sizePicker.inputValue(),largeVariant);
 // Unavailable gift colors require the recipient's choice, and an empty catalog has a usable return path.
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&gift='+token+'&variant='+variant);
 await page.getByRole('link',{name:'Back to my gift invitations'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Review in Black'}).count(),0);
 catalogEmpty=true;
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision);
 await page.getByRole('heading',{name:'Your design is saved'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Review in Black'}).count(),0);
 await page.getByRole('link',{name:'Back to my saved designs'}).waitFor();
 catalogEmpty=false;
 await page.setViewportSize({width:1280,height:800});
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&size=M');
 await page.getByRole('button',{name:'Review in Black'}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 revisionColor='black';await page.setViewportSize({width:390,height:844});
 await page.addInitScript(()=>{
   Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.shared=data;}});
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{window.copied=value;}}});
 });
 await page.goto('http://127.0.0.1:4175/network.html');await page.getByText('Private human',{exact:true}).waitFor();await page.getByText('@first_human',{exact:true}).waitFor();await page.getByRole('button',{name:'Show connections inspired by @another_human'}).click();await page.getByText('@third_human',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Share my shirt'}).press('Enter');
 assert.deepEqual(await page.evaluate(()=>window.shared),{url:'https://notaijusti.com/s/'+token});
 await page.getByRole('button',{name:'Copy shirt link'}).click();
 assert.equal(await page.evaluate(()=>window.copied),'https://notaijusti.com/s/'+token);
 assert.equal(settings,null);
 assert.equal(await page.getByText('Inspired by you',{exact:true}).count(),2);
 await page.getByText('2 connections away',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Show connections inspired by @third_human'}).click();
 await page.getByText('3 connections away',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Show connections inspired by @fourth_human'}).click();
 await page.getByText('4 connections away',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.getByRole('button',{name:'Hide connections inspired by @another_human'}).click();assert.equal(await page.getByText('@third_human',{exact:true}).isVisible(),false);await page.getByLabel('The story behind this shirt').fill('My changed story');await page.getByLabel('Show my story').check();await page.getByRole('button',{name:'Save shirt privacy'}).click();await page.getByRole('status').filter({hasText:'privacy settings saved'}).waitFor();assert.equal(settings.p_story_public,true);assert.equal(settings.p_design_public,false);await page.screenshot({path:path.join(tmpdir(),'notai-network-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const privateShirts=route=>route.fulfill({json:['pending','disabled','active'].map((qr_state,i)=>({
   id:shirt,user_id:profile,wearer_id:i===2?order:null,qr_state,qr_token:String(i+1).repeat(32),
   unit_number:i+1,created_at:design.created_at,story:'',story_public:false,design_public:false
 }))});
 await context.route('**/rest/v1/shirts?*',privateShirts);
 await page.reload();
 await page.getByText(/This shirt belongs to its wearer/).waitFor();
 assert.equal(await page.getByRole('button',{name:/Share my shirt|Copy shirt link/}).count(),0);
 await context.unroute('**/rest/v1/shirts?*',privateShirts);
 await page.goto('http://127.0.0.1:4175/gifts.html');await page.getByLabel('Message for your recipient').fill('Your choice!');await page.getByRole('button',{name:'Create gift invitation'}).click();await page.getByRole('textbox',{name:'Gift invitation link'}).waitFor();
 await page.getByRole('button',{name:'Share gift invitation'}).click();
 const invitation=await page.evaluate(()=>window.shared);
 assert.equal(invitation.url,'https://notaijusti.com/gift/'+token);
 assert.match(invitation.text,/review it and pay/);
 assert.ok(!invitation.text.includes('Your choice!'));
 await page.getByRole('button',{name:'Copy invitation message'}).click();
 assert.equal(await page.evaluate(()=>window.copied),invitation.text+' '+invitation.url);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('button',{name:'Make a private gift card'}).first().click();await page.locator('.share-card canvas').waitFor();
 assert.equal(await page.locator('#share-url').count(),0);await page.keyboard.press('Escape');
 assert.equal(await page.locator('#gift-message').inputValue(),'');
 const secondToken='b'.repeat(32);
 const inviteRequest=route=>{
   const input=route.request().postDataJSON();
   if(input.p_close)assert.equal(input.p_close,secondToken);
   else assert.equal(input.p_message,'Second private note');
   return route.fulfill({json:input.p_close?null:secondToken});
 };
 await context.route('**/rest/v1/rpc/gift_invite*',inviteRequest);
 await page.locator('#gift-message').fill('Second private note');
 await page.getByRole('button',{name:'Create gift invitation'}).click();
 const newer=page.locator('section.card').filter({hasText:'Second private note'});
 const original=page.locator('section.card').filter({hasText:'Your choice!'});
 await newer.getByRole('button',{name:'Copy invitation message'}).click();
 assert.equal(await page.evaluate(()=>window.copied),invitation.text+' https://notaijusti.com/gift/'+secondToken);
 await original.getByRole('button',{name:'Copy invitation message'}).click();
 assert.equal(await page.evaluate(()=>window.copied),invitation.text+' '+invitation.url);
 await page.locator('#gift-message').fill('Next unsent message');
 await newer.getByRole('button',{name:'Close invitation'}).click();
 await newer.getByText('Status: closed').waitFor();
 assert.equal(await newer.getByRole('button',{name:'Copy invitation message'}).count(),0);
 assert.equal(await original.getByRole('button',{name:'Copy invitation message'}).count(),1);
 assert.equal(await page.locator('#gift-message').inputValue(),'Next unsent message');
 await context.unroute('**/rest/v1/rpc/gift_invite*',inviteRequest);
 const existingGifts=route=>route.fulfill({json:[
   {status:'invited',token,message:'For you'},{status:'closed',token:'b'.repeat(32),message:'Closed'},
   {status:'submitted',token:'c'.repeat(32),message:'Submitted'}
 ]});
 await context.route('**/rest/v1/rpc/gift_submissions*',existingGifts);
 await page.reload();
 const activeGift=page.getByRole('button',{name:'Copy invitation message'});
 await activeGift.click();
 assert.equal(await activeGift.count(),1);
 assert.equal(await page.evaluate(()=>window.copied),invitation.text+' '+invitation.url);
 await context.unroute('**/rest/v1/rpc/gift_submissions*',existingGifts);
 await page.goto('http://127.0.0.1:4175/gift/'+token);
 const giftSize=page.locator('select').first();
 await giftSize.waitFor();assert.equal(await giftSize.inputValue(),'');
 await giftSize.selectOption(variant);
 await page.getByRole('button',{name:'Share this choice with the giver'}).click();await page.getByRole('status').filter({hasText:'giver can now review'}).waitFor();assert.equal(gifted,true);
 await page.goto('http://127.0.0.1:4175/order.html?id='+order);await page.getByText('TRACK123',{exact:false}).waitFor();await page.getByRole('link',{name:'Order another size'}).waitFor();
 const copyTracking=page.getByRole('button',{name:'Copy tracking number'});
 await copyTracking.click();
 assert.equal(await page.evaluate(()=>window.copied),'TRACK123');
 await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw new Error('Clipboard denied');};});
 await copyTracking.click();
 const fallback=page.getByLabel('Copy tracking number manually');
 assert.equal(await fallback.inputValue(),'TRACK123');
 assert.ok(await fallback.evaluate(n=>n.readOnly&&n.selectionEnd===n.value.length));
 const buyAgain=new URL(await page.getByRole('link',{name:'Buy this shirt again'}).getAttribute('href'),page.url());
 assert.deepEqual(Object.fromEntries(buyAgain.searchParams),{revision,style:'71',size:'M',reorder:shirt});
 const units=page.locator('.handoff-statuses>div');
 assert.deepEqual(await units.allTextContents(),['Shirt 1Accepted','Shirt 2Invitation pending']);
 handoffOffline=true;await page.reload();await page.getByText('Shirt handoff status is temporarily unavailable.').waitFor();
 await page.getByText('TRACK123',{exact:false}).waitFor();
 await page.goto('http://127.0.0.1:4175/');assert.equal(await page.locator('#shirts .selected').innerText(),'Black');await page.waitForFunction(()=>document.querySelector('#shirts [data-color=charcoal]').disabled);
 assert.equal(await page.getByRole('button',{name:'Charcoal shirt',exact:true}).isDisabled(),true);
 assert.equal(await page.locator('#shirts .selected').innerText(),'Black');
 await page.locator('#starter').selectOption('family');assert.equal(await page.locator('#l1').inputValue(),'proud of my people');await page.screenshot({path:path.join(tmpdir(),'notai-customizer-mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);

 // Preserve the submitted choice across an asynchronous stock rejection.
 let releaseCheckout;
 const held=new Promise(resolve=>{releaseCheckout=resolve;});
 const submissions=[];
 const delayedStock=async route=>{
   submissions.push(route.request().postDataJSON());
   await held;
   await route.fulfill({status:409,json:{stock_state:'unavailable',error:'That size just sold out.'}});
 };
 await context.route('**/api/checkout',delayedStock);
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision+'&size=M');
 await page.locator('#confirm-proof').check();
 const submitted=page.waitForRequest(r=>r.url().endsWith('/api/checkout')&&r.method()==='POST');
 await page.getByRole('button',{name:'Continue to secure checkout'}).click();
 await submitted;
 try{
   for(const selector of ['#variant','#garment-style','#quantity','#use-credit','#confirm-proof','.purchase-form [type=submit]'])
     assert.equal(await page.locator(selector).isDisabled(),true,selector);
   await page.locator('.purchase-form').evaluate(form=>form.requestSubmit());
   // A restored form value must never change the target of the stock response.
   await page.locator('#variant').evaluate((el,id)=>{el.value=id;},largeVariant);
 }finally{releaseCheckout();}
 await page.getByText('That size just sold out.').waitFor();
 assert.equal(submissions.length,1);assert.equal(submissions[0].variant_id,variant);
 assert.equal(await page.locator('#variant option[value="'+variant+'"]').isDisabled(),true);
 assert.equal(await page.locator('#variant option[value="'+largeVariant+'"]').isDisabled(),false);
 assert.equal(await page.locator('#quantity').isEnabled(),true);
 assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 await context.unroute('**/api/checkout',delayedStock);

 // A changed size must be reviewed again, and a finished checkout keeps its request identity.
 let terminalKey;
 await context.route('**/api/checkout',async route=>{
   terminalKey=route.request().postDataJSON().request_key;
   await route.fulfill({status:409,json:{checkout_state:'finished',order_id:order,error:'This checkout has already finished. Check your orders.'}});
 });
 await page.goto('http://127.0.0.1:4175/checkout.html?revision='+revision);
 await page.locator('#confirm-proof').check();
 await page.locator('#variant').selectOption(largeVariant);
 assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 await page.locator('#confirm-proof').check();
 await page.getByRole('button',{name:'Continue to secure checkout'}).click();
 await page.getByRole('link',{name:'View existing order'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Continue to secure checkout'}).isVisible(),false);
 assert.equal(await page.getByRole('link',{name:'View existing order'}).getAttribute('href'),'/order.html?id='+order);
 assert.equal(await page.evaluate(({revision})=>JSON.parse(sessionStorage.getItem('notai-checkout:'+revision+':')).key,{revision}),terminalKey);
 const offsets=[];
 await context.route('**/rest/v1/rpc/list_my_designs',async route=>{
   const offset=route.request().postDataJSON().p_offset;offsets.push(offset);
   const count=offset===0?24:1;
   await route.fulfill({json:Array.from({length:count},(_,i)=>({id:revision,name:'Gift design '+(offset+i+1),revision:design}))});
 });
 await page.goto('http://127.0.0.1:4175/gift/'+token);
 await page.getByRole('button',{name:'Load more designs'}).waitFor();
 await page.getByRole('button',{name:'Load more designs'}).click();
 await page.getByRole('heading',{name:'Gift design 25',exact:true}).waitFor();
 assert.deepEqual(offsets,[0,24]);
 assert.equal(await page.getByRole('button',{name:'Load more designs'}).isVisible(),false);
 // A failed customer page must be retryable at the same offset, with the existing rows intact.
 let historyOnline=true;
 await context.route('**/api/order-artwork?*',route=>{
   assert.equal(route.request().headers().authorization,'Bearer '+session.access_token);
   assert.equal(new URL(route.request().url()).searchParams.get('ids'),order);
   return historyOnline?route.fulfill({json:{versions:{[order]:'notai-print-v3'}}}):route.fulfill({status:503,json:{}});
 });
 let previousRepeat=null;
 const lookups=[];
 const orderOffsets=[];let failed=false,refunded=1200;
 await context.route('**/rest/v1/orders?*',async route=>{
   const url=new URL(route.request().url()),start=Number(url.searchParams.get('offset')||0);
   if(url.searchParams.has('idempotency_key')){
     assert.equal(url.searchParams.get('user_id'),'eq.'+profile);
     lookups.push(url.searchParams.get('idempotency_key'));
     if(previousRepeat==='offline')return route.fulfill({status:400,json:{message:'Unavailable'}});
     return route.fulfill({json:previousRepeat?[previousRepeat]:[]});
   }
   const row={id:order,order_number:1,payment_status:'partially_refunded',fulfillment_status:'shipped',
     total_minor:3299,refunded_minor:refunded,currency:'USD',created_at:design.created_at};
   if(url.searchParams.has('id'))return route.fulfill({json:{...row,subtotal_minor:2799,shipping_minor:500,tax_minor:0,discount_minor:0,credit_minor:0}});
   assert.match(url.searchParams.get('select'),/order_items\(.*personalization_snapshot/);
   orderOffsets.push(start);
   if(!start)row.order_items=[{id:shirt,revision_id:revision,quantity:2,
     product_snapshot:{product_name:'Purchased shirt',size:'2XL',color:'black'},
     personalization_snapshot:design}];
   if(start===24&&!failed){failed=true;return route.fulfill({status:400,json:{message:'Simulated page failure'}});}
   return route.fulfill({json:Array.from({length:start===0?24:1},(_,i)=>({
     ...row,order_number:start+i+1,...(i===1?{order_items:[{product_snapshot:{size:'L',color:'navy',product_name:'Retired shirt'}}]}:i?{order_items:[]}:{} )
   }))});
 });
 await page.goto('http://127.0.0.1:4175/orders.html');
 await page.getByRole('button',{name:'Load more'}).click();
 await page.getByRole('button',{name:'Try again'}).waitFor();
 assert.equal(await page.locator('#items article').count(),24);
 await page.getByRole('button',{name:'Try again'}).click();
 await page.getByRole('heading',{name:'Order #25',exact:true}).waitFor();
 assert.deepEqual(orderOffsets,[0,24,24]);
 const historyItem=page.locator('#items article').first();
 await historyItem.getByText('Black · Size 2XL · Qty 2').waitFor();
 assert.match(await historyItem.locator('.mockup-art').getAttribute('alt'),/A real human/);
 const historicalFront=decodeURIComponent((await historyItem.locator('.mockup-art').getAttribute('src')).split(',')[1]);
 assert.ok(historicalFront.includes(iconGroup('soccer',design.accent_color,{legacy:true})));
 assert.ok(!historicalFront.includes(iconGroup('soccer',design.accent_color)));
 await page.getByText('Retired shirt',{exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByRole('link',{name:'Buy this shirt again'}).click();
 await page.locator('#variant').waitFor();
 assert.equal(await page.locator('#variant').inputValue(),largeVariant);
 assert.equal(await page.locator('#quantity').inputValue(),'1');
 assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 assert.equal(await page.locator('#use-credit').isChecked(),false);
 assert.equal(await page.evaluate(()=>history.state.checkoutAttempt.storageKey),'notai-checkout:'+revision+':reorder:'+shirt);
 const repeatKey=await page.evaluate(()=>history.state.checkoutAttempt.key);
 assert.notEqual(repeatKey,terminalKey);
 await page.reload();await page.locator('#variant').waitFor();
 assert.equal(await page.evaluate(()=>history.state.checkoutAttempt.key),repeatKey);
 const repeatUrl=page.url();
 const visitAgain=async()=>{
   const count=lookups.length;
   await page.goto('http://127.0.0.1:4175/orders.html');
   await page.getByRole('link',{name:'Buy this shirt again'}).click();
   await page.locator('#variant').waitFor();
   assert.equal(page.url(),repeatUrl);
   assert.equal(lookups.length,count+1);
   assert.equal(await page.locator('#confirm-proof').isChecked(),false);
   return page.evaluate(()=>history.state.checkoutAttempt.key);
 };
 const previousSubmission=terminalKey;
 for(const status of [null,'offline',{payment_status:'pending',fulfillment_status:'unfulfilled'},
   {payment_status:'failed',fulfillment_status:'unfulfilled'}]){
   previousRepeat=status;
   assert.equal(await visitAgain(),repeatKey);
   assert.equal(lookups.at(-1),'eq.'+repeatKey);
 }
 previousRepeat={payment_status:'paid',fulfillment_status:'shipped'};
 await page.reload();await page.locator('#variant').waitFor();
 assert.equal(await page.evaluate(()=>history.state.checkoutAttempt.key),repeatKey);
 let lastKey=repeatKey;
 for(const [payment_status,fulfillment_status] of [['paid','unfulfilled'],['partially_refunded','shipped'],['refunded','cancelled'],['failed','cancelled']]){
   previousRepeat={payment_status,fulfillment_status};
   const fresh=await visitAgain();
   assert.equal(lookups.at(-1),'eq.'+lastKey);
   assert.notEqual(fresh,lastKey);
   await page.reload();await page.locator('#variant').waitFor();
   assert.equal(await page.evaluate(()=>history.state.checkoutAttempt.key),fresh);
   lastKey=fresh;
 }
 assert.equal(terminalKey,previousSubmission,'A fresh reorder must never submit itself');
 await page.locator('#confirm-proof').check();
 await page.getByRole('button',{name:'Continue to secure checkout'}).click();
 await page.getByRole('link',{name:'View existing order'}).waitFor();
 assert.equal(terminalKey,lastKey);
 previousRepeat=null;
 // Returning from a saved design should work just like buying again from order history.
 const ordinaryUrl='http://127.0.0.1:4175/checkout.html?revision='+revision+'&variant='+largeVariant;
 async function ordinaryVisit(status){
   previousRepeat=status;
   await page.goto('http://127.0.0.1:4175/orders.html');
   await page.goto(ordinaryUrl);
   await page.locator('#variant').waitFor();
   assert.equal(await page.locator('#confirm-proof').isChecked(),false);
   return page.evaluate(()=>history.state.checkoutAttempt.key);
 }
 assert.equal(await ordinaryVisit('offline'),previousSubmission);
 assert.equal(await ordinaryVisit({payment_status:'pending',fulfillment_status:'unfulfilled'}),previousSubmission);
 const newKey=await ordinaryVisit({payment_status:'paid',fulfillment_status:'unfulfilled'});
 assert.equal(lookups.at(-1),'eq.'+previousSubmission);
 assert.notEqual(newKey,previousSubmission);
 await page.reload();await page.locator('#variant').waitFor();
 assert.equal(await page.evaluate(()=>history.state.checkoutAttempt.key),newKey);
 assert.equal(terminalKey,lastKey,'A new visit must not send a checkout request');
 previousRepeat=null;
 const soldOut=r=>r.fulfill({json:{stock:{[largeVariant]:'unavailable',[variant]:'available'}}});
 await context.route('**/api/shirt-stock*',soldOut);
 await page.goto(repeatUrl);await page.locator('#variant').waitFor();
 assert.equal(await page.locator('#variant').inputValue(),'');
 assert.equal(await page.locator('#confirm-proof').isChecked(),false);
 await page.getByText(/is currently unavailable. Choose a replacement/).waitFor();
 await context.unroute('**/api/shirt-stock*',soldOut);
 historyOnline=false;
 await page.goto('http://127.0.0.1:4175/orders.html');
 await historyItem.getByText('Preview unavailable').waitFor();
 assert.equal(await historyItem.locator('.mockup-art').count(),0);
 historyOnline=true;
 await page.getByRole('link',{name:'View order'}).first().click();
 const originalTotal=page.locator('.cost-rows > div').filter({has:page.locator('dt').getByText('Original total',{exact:true})});await originalTotal.locator('dd').getByText('$32.99',{exact:true}).waitFor();
 for(const text of ['Refunded: $12.00','Net paid: $20.99'])await page.getByText(text,{exact:true}).waitFor();
 refunded=3299;await page.reload();
 await page.getByText('Net paid: $0.00',{exact:true}).waitFor();
 let abandoned='unpaid',cancelCount=0;
 await context.route('**/rest/v1/orders?*',route=>route.fulfill({json:{order_number:19,payment_status:abandoned==='cancelled'?'failed':'pending',fulfillment_status:abandoned==='cancelled'?'cancelled':'unfulfilled',subtotal_minor:2799,shipping_minor:599,tax_minor:0,discount_minor:0,credit_minor:0,total_minor:3398,refunded_minor:0,currency:'USD'}}));
 await context.route('**/api/order-payment',route=>{
   const b=route.request().postDataJSON();assert.equal(b.order_id,order);
   if(b.action==='cancel'){cancelCount++;abandoned='cancelled';}
   if(b.action==='resume')return route.fulfill({json:{state:'checkout',url:'https://checkout.stripe.com/test-recovery'}});
   return route.fulfill({json:{state:abandoned}});
 });
 await context.route('https://checkout.stripe.com/test-recovery',route=>route.fulfill({contentType:'text/html',body:'Test checkout'}));
 const detail='http://127.0.0.1:4175/order.html?id='+order;
 await page.goto(detail);await page.getByRole('button',{name:'Complete payment'}).click();
 await page.waitForURL('https://checkout.stripe.com/test-recovery');
 await page.goto(detail);await page.getByRole('button',{name:'Cancel unpaid order'}).click();
 assert.equal(await page.getByRole('link',{name:'Buy this shirt again'}).count(),0);
 await page.getByRole('button',{name:'Keep order'}).click();assert.equal(cancelCount,0);
 await page.getByRole('button',{name:'Cancel unpaid order'}).click();await page.getByRole('button',{name:'Yes, cancel order'}).click();
 await page.getByText('Cancelled · Unpaid',{exact:true}).waitFor();assert.equal(cancelCount,1);
 assert.equal(await page.getByRole('button',{name:'Complete payment'}).count(),0);
 abandoned='processing';await page.reload();await page.getByRole('button',{name:'Refresh payment status'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Cancel unpaid order'}).count(),0);
 abandoned='retryable';await page.reload();
 const retryPayment=page.getByRole('button',{name:'Retry this payment link'});
 await retryPayment.waitFor();
 assert.equal(await page.getByRole('button',{name:'Cancel unpaid order'}).count(),0);
 await retryPayment.press('Enter');
 await page.waitForURL('https://checkout.stripe.com/test-recovery');
 abandoned='unpaid';await page.goto(detail);
 const changedPrice={old_items:2799,new_items:2999,old_shipping:599,new_shipping:699,currency:'USD'};
 await context.route('**/api/order-payment',route=>{
   const b=route.request().postDataJSON();
   if(b.action==='resume')return route.fulfill({json:{state:'price_changed',quote:changedPrice}});
   if(b.action==='replace'){assert.deepEqual(b.price_quote,changedPrice);return route.fulfill({json:{state:'replacement',path:'/checkout.html?revision='+revision+'&replaces='+order}});}
   return route.fulfill({json:{state:'unpaid'}});
 });
 await page.reload();await page.getByRole('button',{name:'Complete payment'}).click();
 await page.getByText(/were \$33.98 and are now \$36.98/).waitFor();
 await page.getByRole('button',{name:'Accept updated price and review checkout'}).click();
 await page.waitForURL('**/checkout.html?revision='+revision+'&replaces='+order);
 // The shipment deep link works before dispatch and stays attached to individual packages.
 let shippingRows=[],trackingOffline=false,shippingStatus='in_production';
 await context.route('**/rest/v1/orders?*',route=>route.fulfill({json:{
   order_number:7,payment_status:'paid',fulfillment_status:shippingStatus,subtotal_minor:2799,
   shipping_minor:500,tax_minor:0,discount_minor:0,credit_minor:0,total_minor:3299,refunded_minor:0,currency:'USD'
 }}));
 await context.route('**/rest/v1/shipments?*',route=>trackingOffline
   ?route.fulfill({status:400,json:{message:'Simulated shipment lookup failure'}})
   :route.fulfill({json:shippingRows}));
 await page.setViewportSize({width:390,height:844});
 // The paid shipment belongs to a different order than the abandoned checkout above.
 const shippedOrder='40000000-0000-4000-8000-000000000042';
 handoffOffline=false;
 let requestHistory=[];
 await context.route('**/api/order-help*',route=>{
   if(route.request().method()==='POST'){
     const data=route.request().postDataJSON();
     assert.equal(data.order_id,shippedOrder);assert.equal(data.reason,'damaged');
     requestHistory=[{...data,created_at:design.created_at,id:shippedOrder}];
   }
   return route.fulfill({json:{cancel:false,requests:requestHistory}});
 });
 await page.goto('http://127.0.0.1:4175/order.html?id='+shippedOrder+'#shipments');
 const trackingSection=page.getByRole('region',{name:'Shipment tracking'});
 await trackingSection.getByText(/Your order is in production/).waitFor();
 assert.equal(await trackingSection.getByRole('link').count(),0);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'shipments');
 shippingStatus='shipped';
 shippingRows=[{carrier:'UPS',tracking_number:'1Z-TEST',shipped_at:design.created_at}];
 await page.reload();
 const singleTracking=trackingSection.getByRole('link',{name:'Track package',exact:true});
 await singleTracking.waitFor();
 assert.equal(await singleTracking.getAttribute('href'),'https://www.ups.com/track?tracknum=1Z-TEST');
 await page.getByText('Request a review',{exact:true}).click();
 assert.equal(await page.locator('option[value="cancel"]').count(),0);
 await page.getByLabel('What can we help with?').selectOption('damaged');
 await page.getByLabel('Describe the issue').fill('\u200b');
 await page.getByRole('button',{name:'Submit request'}).click();
 await page.getByText(/Message must contain visible text/).waitFor();assert.equal(requestHistory.length,0);
 await page.getByLabel('Describe the issue').fill('Seam torn at delivery');
 await page.getByRole('button',{name:'Submit request'}).click();
 await page.getByText('Review requested',{exact:true}).waitFor();
 assert.equal(requestHistory[0].message,'Seam torn at delivery');
 requestHistory[0].reply='We will review the seam.\n<b>Sam & Lee</b>';
 await page.reload();await page.getByText('Shop response · Request a review').click();
 const reviewedReply=page.getByText('We will review the seam.');
 await reviewedReply.waitFor();
 assert.equal(await reviewedReply.textContent(),requestHistory[0].reply);
 assert.equal(await reviewedReply.locator('b').count(),0);
 shippingRows.push({carrier:'Test carrier',tracking_url:'https://carrier.example/track/second',returned_at:design.created_at});
 await page.reload();
 await trackingSection.getByRole('heading',{name:'Package 2'}).waitFor();
 assert.equal(await trackingSection.getByRole('link',{name:'Track package 1'}).getAttribute('href'),'https://www.ups.com/track?tracknum=1Z-TEST');
 assert.equal(await trackingSection.getByRole('link',{name:'Track package 2'}).getAttribute('href'),'https://carrier.example/track/second');
 await trackingSection.getByText(/Returned to sender/).waitFor();
 await trackingSection.getByRole('button',{name:'Copy tracking number for package 1'}).click();
 assert.equal(await page.evaluate(()=>window.copied),'1Z-TEST');
 assert.equal(await trackingSection.getByRole('button',{name:/Copy tracking number/}).count(),1);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 trackingOffline=true;await page.reload();
 await trackingSection.getByText(/Tracking is temporarily unavailable/).waitFor();
 await page.getByRole('heading',{name:'Order summary'}).waitFor();
 const totalRow=page.locator('.cost-rows > div').filter({has:page.locator('dt').getByText('Total',{exact:true})});await totalRow.locator('dd').getByText('$32.99',{exact:true}).waitFor();
 // A new shipping setting must never rewrite a historical receipt.
 const delivery=page.locator('.cost-rows > div').filter({has:page.locator('dt').getByText('Shipping',{exact:true})}).locator('dd');
 assert.equal(await delivery.innerText(),'$5.00');
 await context.route('**/rest/v1/orders?*',route=>route.fulfill({json:{
   order_number:8,payment_status:'paid',fulfillment_status:'shipped',subtotal_minor:2799,
   shipping_minor:0,tax_minor:0,discount_minor:0,credit_minor:0,total_minor:2799,refunded_minor:0,currency:'USD'
 }}));
 await page.goto('http://127.0.0.1:4175/order.html?id=40000000-0000-4000-8000-000000000043');
 await delivery.getByText('Included',{exact:true}).waitFor();
 assert.equal(await totalRow.locator('dd').innerText(),'$27.99');
 // Another tab changes accounts while a page of customer orders is still in flight.
 const sessionKey='sb-dompwdardnqvmoncawrk-auth-token';
 const switcher=await context.newPage();
 await switcher.route('**/session-fixture.html',r=>r.fulfill({contentType:'text/html',body:'Session fixture'}));
 await switcher.goto('http://127.0.0.1:4175/session-fixture.html');
 const invitations=await context.newPage();
 invitations.on('pageerror',error=>errors.push(error.message));
 await invitations.route('**/rest/v1/rpc/gift_submissions*',r=>r.fulfill({json:[
   {token,message:'Private for Pat',status:'invited'},
   {token:secondToken,message:'A second gift',status:'submitted',design,variant_id:variant}
 ]}));
 await invitations.goto('http://127.0.0.1:4175/gifts.html');
 await invitations.getByText('Private for Pat').waitFor();
 await invitations.getByRole('button',{name:'Copy invitation message'}).waitFor();
 let finishNext;
 const waiting=new Promise(done=>{finishNext=done;});
 const reads=[];
 await invitations.route('**/rest/v1/rpc/save_design*',async route=>{
   await waiting;
   await route.fulfill({json:{revision_id:revision}});
 });
 const saving=invitations.waitForRequest(r=>r.url().includes('/rpc/save_design'));
 const savedGift=invitations.waitForResponse(r=>r.url().includes('/rpc/save_design'));
 await invitations.getByRole('button',{name:'Review and buy this gift'}).click();
 await saving;
 await page.route('**/rest/v1/orders?*',async route=>{
   const offset=Number(new URL(route.request().url()).searchParams.get('offset')||0);
   reads.push(offset);
   if(offset)await waiting;
   await route.fulfill({json:Array.from({length:offset?1:24},(_,i)=>({
     id:order,order_number:offset+i+1,created_at:design.created_at,total_minor:2799,currency:'USD',
     payment_status:'paid',fulfillment_status:'shipped',
     order_items:i?[]:[{id:shirt,revision_id:revision,quantity:1,personalization_snapshot:design,product_snapshot:{size:'M'}}]
   }))});
 });
 await page.goto('http://127.0.0.1:4175/orders.html');
 await page.locator('#items article').first().locator('.mockup-art').waitFor();
 const rotate=async next=>switcher.evaluate(([key,next])=>localStorage.setItem(key,JSON.stringify(next)),[sessionKey,next]);
 await rotate({...session,refresh_token:'same-user-renewal'});
 const moreRequested=page.waitForRequest(r=>r.url().includes('/rest/v1/orders?')&&new URL(r.url()).searchParams.get('offset')==='24');
 await page.getByRole('button',{name:'Load more'}).click();
 await moreRequested;
 const secondId='00000000-0000-4000-8000-000000000055';
 const nextToken=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:secondId,exp:session.expires_at})).toString('base64url')+'.next';
 const delayed=page.waitForResponse(r=>r.url().includes('/rest/v1/orders?')&&new URL(r.url()).searchParams.get('offset')==='24');
 await rotate({...session,access_token:nextToken,user:{...user,id:secondId}});
 for(const tab of [page,invitations]){
   await tab.getByRole('heading',{name:'Account changed'}).waitFor();
   assert.equal(await tab.locator('#items,.mockup-art,#load-more,.gift-sharing').count(),0);
 }
 finishNext();await Promise.all([delayed,savedGift]);
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
 assert.deepEqual(reads,[0,24]);
 assert.doesNotMatch(await page.locator('body').innerText(),/Order #|A real human/);
 assert.doesNotMatch(await invitations.locator('body').innerText(),/Private for Pat/);
 assert.equal(new URL(invitations.url()).pathname,'/account.html');
 await invitations.getByRole('heading',{name:'Account changed'}).waitFor();
 await invitations.close();
 await page.goto('http://127.0.0.1:4175/orders.html');
 await page.getByRole('button',{name:'Load more'}).waitFor();
 await switcher.evaluate(key=>localStorage.removeItem(key),sessionKey);
 await page.getByRole('heading',{name:'You’re signed out'}).waitFor();
 assert.equal(await page.locator('#items,.mockup-art,#load-more').count(),0);
 await switcher.close();
 assert.deepEqual(errors,[]);console.log('PASS: shared designs, QR pages/referral capture, proof, checkout request, privacy settings, network, gift invitation/reply, order tracking, design starters, mobile layout');
}finally{await browser.close();server.close();}
