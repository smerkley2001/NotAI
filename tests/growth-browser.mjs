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
 await context.route('**/api/occasions*',route=>route.fulfill({json:{occasions:[]}}));
 await page.goto(origin);await page.waitForFunction(()=>typeof window.notaiDesigner?.artworkPng==='function');
 await page.getByRole('button',{name:'Allow measurement'}).waitFor();
 // Both the first word and the actual shirt design belong in the first viewport.
 for(const [width,height] of [[1280,720],[320,640],[390,844]]){
   await page.setViewportSize({width,height});
   await page.locator(width>800?'#shirtPhoto':'#mobile-preview-image .shirt-photo').waitFor();
   const entry=await page.evaluate(()=>{
     const rect=selector=>document.querySelector(selector).getBoundingClientRect();
     const shirt=rect(innerWidth>800?'#shirtPhoto':'#mobile-preview-image .shirt-photo');
     return {field:rect('#l1').bottom,shirt:shirt.top+shirt.height*.7,page:document.documentElement.scrollWidth,width:innerWidth,height:innerHeight};
   });
   assert.ok(entry.field<=entry.height&&entry.shirt<=entry.height&&entry.page<=entry.width,JSON.stringify(entry));
   await page.locator('#browse-inspiration').click();
   await page.locator('.inspiration-card').first().waitFor();
   assert.ok(await page.evaluate(()=>{
     const dialog=document.querySelector('#inspiration-dialog'),button=dialog.querySelector('.inspiration-card button');
     return dialog.scrollWidth<=dialog.clientWidth&&button.getBoundingClientRect().bottom<=innerHeight;
   }));
   if(width<700)assert.equal(await page.evaluate(()=>document.activeElement.id),'close-inspiration');
   await page.keyboard.press('Escape');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'browse-inspiration');
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
 }
 for(const [width,height] of [[844,390],[568,320]]){
   await page.setViewportSize({width,height});
   await page.locator('#browse-inspiration').click();
   const first=page.locator('.inspiration-card button').first();
   assert.equal(await page.evaluate(()=>document.activeElement.id),'close-inspiration');
   assert.ok(await first.evaluate(b=>{
     const box=b.getBoundingClientRect();
     return box.bottom<=b.closest('.inspiration-list').getBoundingClientRect().bottom&&
       document.elementFromPoint(box.x+box.width/2,box.bottom-2)===b;
   }),String(width));
   await page.keyboard.press('Escape');
 }
 await page.setViewportSize({width:390,height:844});
 await page.locator('#browse-inspiration').click();
 await page.locator('#inspiration-more').click();
 assert.equal(await page.locator('.inspiration-card').count(),16);
 assert.equal(await page.evaluate(()=>document.activeElement===document.querySelectorAll('.inspiration-card button')[8]),true);
 await page.locator('#inspiration-category').selectOption('Pets');
 assert.equal(await page.locator('.inspiration-card').count(),3);
 await page.getByRole('button',{name:'Use idea: Dog person'}).click();
 assert.equal(await page.locator('#l1').inputValue(),'My dog gets me.');
 assert.equal(await page.locator('#l2').inputValue(),'Everyone else is learning.');
 assert.equal(await page.locator('#inspiration-dialog').isVisible(),false);
 assert.equal(events.length,0,'no tracking before affirmative choice');
 const prior=await page.evaluate(()=>window.notaiDesigner.read());
 page.once('dialog',d=>d.dismiss());
 await page.locator('#starter').selectOption('family');
 assert.deepEqual(await page.evaluate(()=>window.notaiDesigner.read()),prior);
 assert.equal(await page.locator('#starter').inputValue(),'');
 await page.getByRole('button',{name:'Allow measurement'}).click();
 const applied=page.waitForRequest(r=>r.url().endsWith('action=event')&&r.postDataJSON().event==='personalized');
 page.once('dialog',d=>d.accept());
 await page.locator('#starter').selectOption('family');
 await applied;
 assert.equal(await page.locator('#l1').inputValue(),'proud of my people');
 assert.ok(events.some(e=>e.event==='idea_used'&&e.idea_key==='starter-family'));
 await page.locator('#l1').fill('A personal test design');
 await page.waitForFunction(()=>window.notaiGrowthSent?.size>=3);
 await page.waitForTimeout(250);
 assert.ok(events.some(e=>e.event==='visit'));assert.ok(events.some(e=>e.event==='design_started'));assert.ok(events.some(e=>e.event==='personalized'));
 for(const event of events){assert.ok(!JSON.stringify(event).includes('A personal test design'));assert.ok(Object.keys(event).every(k=>['session_id','event','device','source','style','color','size','occasion','idea_key','campaign'].includes(k)));}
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
 await exerciseAccountAndModeration(browser,origin,errors);
 assert.deepEqual(errors,[]);console.log('PASS: responsive ideas, consent, design guidance, unsubscribe, email preferences, processing results and photo moderation.');
}finally{await browser.close();await new Promise(r=>server.close(r));}

async function exerciseAccountAndModeration(browser,origin,errors){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 const page=await context.newPage(),id='00000000-0000-4000-8000-000000000019';
 const user={id,email:'shopper@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',role:'authenticated',aud:'authenticated',user_metadata:{full_name:'Test Customer'}};
 const story={id,order_id:id,display_name:'Test customer',story:'My favorite shirt\n<em>Jo & Alex</em>',version:3,state:'pending',submitted_at:user.email_confirmed_at,consent_at:user.email_confirmed_at};
 let dailyLimit=500,held=true;
 let profile=null,preferences={checkout_reminders:false,story_invitations:true},saves=0,photos=0,published=null,batches=0,reviewed=false;
 const load=Promise.withResolvers(),save=Promise.withResolvers();
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await context.addInitScript(session=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify(session)),{
   user,access_token:'offline-test',refresh_token:'offline-test',token_type:'bearer',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600
 });
 await context.route('https://*.supabase.co/**',route=>{
   const req=route.request(),table=new URL(req.url()).pathname.split('/').pop();
   if(table==='profiles'&&req.method()==='POST')profile={id,auth_user_id:id,full_name:user.user_metadata.full_name,network_visibility:'private',archived_at:null};
   const data={user,profiles:profile,shopping_performance:{
      shop:{orders:2,new_customers:1,incomplete:2,contribution:null,first_order_limit:null,issued:0,pending:0,qr_revenue:0,qr_orders:0,redeemed:0,revenue:6796},
      styles:[{style:'71',shirts:2,orders:2,revenue:6796,contribution:null,incomplete:2}],
      first_campaigns:[{source:'direct',campaign:null,visits:1,orders:1,revenue:3398}],
      campaigns:[{campaign:'teachers.ad1',visits:6,orders:1,new_customers:1,revenue:3398,spend:523,contribution:null}],ideas:[],stops:{payment:3}
    },shop_owners:{auth_user_id:id},resume_my_shirt:null,
    orders:{id,order_number:1001,payment_status:'paid',fulfillment_status:'delivered',created_at:user.email_confirmed_at,subtotal_minor:2799,shipping_minor:599,total_minor:3398,credit_minor:0,discount_minor:0,tax_minor:0,refunded_minor:0,currency:'USD'}
   };
   return route.fulfill({contentType:'application/json',body:JSON.stringify(Object.hasOwn(data,table)?data[table]:[])});
 });
 await context.route('**/api/customer-mail?**',async route=>{
   const req=route.request(),action=new URL(req.url()).searchParams.get('action');
   if(action==='status')return route.fulfill({json:{enabled:true,optional:false}});
   if(action==='preferences'){
     if(req.method()==='POST'){saves++;await save.promise;preferences=req.postDataJSON();}
     else await load.promise;
     return route.fulfill({json:preferences});
   }
   if(action==='resolve-review'){
     assert.deepEqual(req.postDataJSON(),{job:id,decision:'close',confirmed:true});reviewed=true;
     return route.fulfill({json:{ok:true}});
   }
   if(action==='owner-status')return route.fulfill({json:{sending:true,optional:false,
     ...(reviewed?{}:{reviews:[{id,kind:'delivered',first_attempt:new Date().toISOString(),order_number:42}],reviewPage:{total:1,page:1,pages:1,page_size:25}}),items:[{kind:'payment_confirmed',state:'pending',count:1}]}});
   if(action==='process-due')return route.fulfill({json:++batches===1?{state:'retry_pending',failed:1}:{state:'processed',sent:2,failed:1,cancelled:1}});
   return route.fulfill({status:404});
 });
 await context.route('**/api/growth?**',async route=>{
   const req=route.request(),url=new URL(req.url()),action=url.searchParams.get('action');
   if(action==='status')return route.fulfill({json:{enabled:true}});
   if(action==='protections'){
     if(req.method()==='POST'){
       const body=req.postDataJSON();
       if(body.action==='limit'){assert.equal(body.expected,500);dailyLimit=body.cents;}
       else{assert.deepEqual(body,{action:'review',id,decision:'approved',note:'Checked'});held=false;}
     }
     const items=held?[{id,order_number:33,amount:300,currency:'USD',reason:'velocity'}]:[];
     return route.fulfill({json:{page:1,count:items.length,items,ai_spend:80,ai_limit:dailyLimit,wording_cost:5,image_cost:40,codes:100,mail_alert:true,step_up:2,blocked:1}});
   }
   if(action==='report')return route.fulfill({json:{sessions:0,steps:{}}});
   if(action==='moderation')return route.fulfill({json:{items:published?[]:[story],count:published?0:1,page:1}});
   if(action==='photo'){
     assert.equal(url.searchParams.get('version'),'3');
     if(++photos===1)return route.fulfill({status:404,json:{error:'Unavailable'}});
     return route.fulfill({contentType:'image/png',headers:{'X-Photo-Review':'review-test'},body:photos===2?'broken':await readFile('dist/shirt-black-front.png')});
   }
   if(action==='moderate'){published=req.postDataJSON();return route.fulfill({json:{ok:true}});}
   if(action==='my-story')return route.fulfill({json:{eligible:true,item:{...story,state:'published',review_note:published.note}}});
   return route.fulfill({status:404});
 });
 await page.goto(origin+'/account.html');
 await page.locator('#profile-form [type=submit]').click();
 const panel=page.locator('#email-preferences'),boxes=panel.locator('input'),button=panel.locator('button[type=submit]');
 await panel.getByText('Loading preferences…').waitFor();
 assert.equal(await button.isDisabled(),true);
 assert.equal(await boxes.first().isDisabled(),true);
 load.resolve();
 await panel.getByText('Optional emails are paused.',{exact:false}).waitFor();
 await page.waitForFunction(()=>document.querySelector('#email-preferences input')?.disabled===false);
 assert.equal(await boxes.last().isChecked(),true);
 await boxes.first().check();await button.click();
 await panel.getByText('Saving preferences…').waitFor();
 assert.equal(await button.isDisabled(),true);assert.equal(await boxes.last().isDisabled(),true);
 await panel.locator('form').evaluate(f=>f.requestSubmit());
 save.resolve();
 await panel.getByText('Your preferences are saved.').waitFor();
 assert.equal(saves,1);assert.deepEqual(preferences,{checkout_reminders:true,story_invitations:true});
 await page.reload();await page.waitForFunction(()=>document.querySelector('#email-preferences input')?.checked);
 assert.equal(await boxes.last().isChecked(),true);
 await page.goto(origin+'/owner-growth.html');
 await page.locator('#performance-report').getByText('teachers.ad1',{exact:true}).waitFor();
 await page.getByRole('table',{name:'Where did these visits start?'}).getByText('Untagged').waitFor();
 const guard=page.locator('#shop-protections');
 await guard.getByText(/1 to review/).click();
 await guard.getByText(/2 requests required a password/).waitFor();
 await guard.getByLabel('Daily AI limit (USD)').fill('6.50');
 await guard.getByText('Save limit').click();await guard.getByText(/Daily limit saved/).waitFor();assert.equal(dailyLimit,650);
 await guard.getByText(/Order #33/).click();
 await guard.getByLabel('Review note').fill('Checked');
 await guard.getByText('Approve credit').click();await guard.getByText(/Review saved for order/).waitFor();
 assert.equal(held,false);
 assert.match(await page.locator('#performance-report').innerText(),/Complete first-order/);
 assert.match(await page.locator('#performance-report').innerText(),/\$5\.23/);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 const approve=page.getByRole('button',{name:'Approve & publish'}),inspect=page.getByRole('button',{name:'Inspect submitted photo'});
 const ack=page.getByRole('checkbox',{name:/I reviewed this photo/});
 const storyText=page.locator('.moderation-card .customer-copy').first();
 await storyText.waitFor();assert.equal(await storyText.textContent(),story.story);
 assert.equal(await storyText.locator('em').count(),0);
 await approve.waitFor();assert.ok(await approve.isDisabled());assert.ok(await ack.isDisabled());
 assert.ok(await page.getByRole('button',{name:'Decline',exact:true}).isEnabled());
 for(let i=0;i<2;i++){
   await inspect.click();await page.getByText('Could not load the current photo.',{exact:false}).waitFor();
   assert.ok(await approve.isDisabled());assert.ok(await ack.isDisabled());
 }
 await inspect.click();await page.locator('.moderation-card .story-photo').waitFor();
 assert.ok(await approve.isDisabled());await ack.check();assert.ok(await approve.isEnabled());
 const note='Thank you for sharing this photo.';
 await page.locator('.moderation-card textarea').fill(note);
 await approve.click();await page.getByText('Moderation saved.').waitFor();
 assert.deepEqual(published,{id,version:3,state:'published',photo_review:'review-test',note});
 assert.equal(await page.getByRole('button',{name:'Requeue unsent message'}).count(),0);
 await page.getByRole('button',{name:'Close without sending'}).click();
 await page.getByText('Review closed. No message was sent.').waitFor();
 assert.equal(reviewed,true);
 const processButton=page.getByRole('button',{name:'Process due notifications'});
 await processButton.click();await page.getByText('Processing failed.',{exact:false}).waitFor();
 await processButton.click();await page.getByText('2 sent, 1 failed, 1 cancelled.',{exact:false}).waitFor();
 await page.goto(origin+'/order.html?id='+id+'#share-your-story');
 await page.locator('#share-your-story').getByText(note,{exact:true}).waitFor();
 await context.close();
}
