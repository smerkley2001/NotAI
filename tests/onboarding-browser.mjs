import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {chromium} from 'playwright';

// Simulates the confirmation email being opened in a completely separate browser.
// Persistence, validation and single-use design creation are covered with PostgreSQL in human-network.test.mjs.
const server=createServer(async(req,res)=>{
  try{
    let route=new URL(req.url,'http://localhost').pathname;
    if(route.startsWith('/gift/'))route='/gift.html';
    if(route.startsWith('/s/'))route='/shirt.html';
    if(route==='/')route='/index.html';
    const file=path.resolve('dist','.'+route);
    if(!file.startsWith(path.resolve('dist')+path.sep))throw Error();
    const buf=await readFile(file);
    res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream'});
    res.end(buf);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{}),args:['--no-sandbox']});
try{
  const phone=await browser.newContext({viewport:{height:844,width:390}}),laptop=await browser.newContext();
  const id='00000000-0000-4000-8000-000000000019',designId='20000000-0000-4000-8000-000000000019';
  const user={id,role:'authenticated',aud:'authenticated',email:'new@example.invalid',is_anonymous:false,
    app_metadata:{provider:'email'},user_metadata:{full_name:'New Human'}};
  const jwt=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url')+'.'+
    Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})).toString('base64url')+'.test';
  let staged=null,profile=null;
  const gift='/gift/'+('ab'.repeat(16));
  const errors=[];
  for(const context of [phone,laptop]){
    await context.route('https://fonts.googleapis.com/**',r=>r.abort());
    await context.route('https://dompwdardnqvmoncawrk.supabase.co/**',async route=>{
      const req=route.request(),endpoint=new URL(req.url()).pathname.split('/').pop();
      let body=null;
      if(endpoint==='read_shirt'){
        assert.equal(req.postDataJSON().p_token,'p7km-3t6b');
        body={handle:'the_wearer',story:null,design:null,token:'af'.repeat(16)};
      }
      if(endpoint==='user')body=user;
      if(endpoint==='verify'){
        const details=req.postDataJSON();
        assert.equal(details.email,user.email);assert.equal(details.type,'email');
        if(details.token!=='00123456')return route.fulfill({status:403,json:{msg:'invalid code'}});
        body={access_token:jwt,refresh_token:'test',expires_in:3600,token_type:'bearer',user};
      }
      if(endpoint==='remember_my_shirt')staged=req.postDataJSON().p_state;
      if(endpoint==='read_gift')body={message:'Choose your gift shirt',status:'invited'};
      if(endpoint==='list_my_designs')body=[];
      if(endpoint==='signup'){const metadata=req.postDataJSON().data;staged=metadata.notai_resume;user.user_metadata=metadata;body={...user,identities:[{id}],session:null};}
      if(endpoint==='profiles'){
        if(req.method()==='POST')profile={...req.postDataJSON(),id,archived_at:null};
        body=profile;
      }
      if(endpoint==='resume_my_shirt'&&staged?.draft)body={design_id:designId,size:staged.draft.size,style:staged.draft.style};
      if(endpoint==='designs')body={id:designId,name:staged.draft.name,archived_at:null};
      if(endpoint==='design_revisions')body=[{...staged.draft.design,id:designId,revision_number:1}];
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
    });
  }
  const page=await phone.newPage();page.on('pageerror',e=>errors.push(e.message));
  const token='af'.repeat(16);
  await page.goto(origin+'/s/p7km-3t6b');
  await page.getByRole('link',{name:'Sign in to keep this connection'}).waitFor();
  await page.getByRole('link',{name:'Start my own design'}).click();
  await page.locator('#l1').fill('Carried across devices');
  await page.locator('.garment-card').filter({hasText:'The Soft Everyday'}).click();
  await page.locator('#shirt-size').selectOption('5XL');
  await page.locator('#save-design').click();
  await page.getByRole('link',{name:'Create an account'}).click();
  await page.getByLabel('Your name').fill('New Human');
  await page.locator('#email-input').fill(user.email);
  await page.getByLabel('Password',{exact:true}).fill('a secure password');
  await page.getByLabel('Confirm password').fill('a secure password');
  await page.getByRole('button',{name:'Create my account'}).click();
  await page.getByRole('status').filter({hasText:'Check your inbox'}).waitFor();
  assert.equal(staged.token,token);assert.equal(staged.draft.design.line1,'Carried across devices');
  assert.equal(staged.draft.size,'5XL');assert.equal(staged.draft.style,12);

  const confirmed=await laptop.newPage();confirmed.on('pageerror',e=>errors.push(e.message));
  await confirmed.goto(origin+'/account.html#'+new URLSearchParams({access_token:jwt,refresh_token:'test',token_type:'bearer',expires_in:'3600',type:'signup'}));
  await confirmed.getByLabel('Your name').waitFor();
  assert.equal(await confirmed.evaluate(()=>localStorage.getItem('notai-referral')),null);
  await confirmed.getByRole('button',{name:'Save profile'}).click();
  await confirmed.waitForURL('**/index.html?design='+designId+'*');
  await confirmed.getByRole('link',{name:'Review and order'}).waitFor();
  assert.equal(await confirmed.locator('#l1').inputValue(),'Carried across devices');
  assert.equal(await confirmed.locator('#shirt-size').inputValue(),'5XL');
  assert.equal(await confirmed.locator('#shirt-style').inputValue(),'12');
  await phone.clearCookies();await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  profile=null;
  await page.goto(origin+gift);
  await page.getByRole('link',{name:'Sign in to choose a design'}).click();
  await page.getByRole('link',{name:'Create an account'}).click();
  await page.getByLabel('Your name').fill('Gift Recipient');
  await page.locator('#email-input').fill(user.email);
  await page.getByLabel('Password',{exact:true}).fill('a secure password');
  await page.getByLabel('Confirm password').fill('a secure password');
  await page.getByRole('button',{name:'Create my account'}).click();
  await page.getByRole('status').filter({hasText:'Check your inbox'}).waitFor();
  assert.equal(user.user_metadata.gift_return,gift);
  await confirmed.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  await confirmed.goto(origin+'/account.html#'+new URLSearchParams({access_token:jwt,refresh_token:'test',token_type:'bearer',expires_in:'3600',type:'signup'}));
  await confirmed.getByLabel('Your name').waitFor();
  await confirmed.getByRole('button',{name:'Save profile'}).click();
  await confirmed.waitForURL(origin+gift);await confirmed.getByText('Choose your gift shirt',{exact:true}).waitFor();
  // Checkout-intent signup: private profile setup only after confirmed email.
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  await confirmed.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  profile=null;
  await phone.route('**/api/growth?**',r=>{
    const action=new URL(r.request().url()).searchParams.get('action');
    return action==='status'?r.fulfill({json:{enabled:true}}):r.fulfill({status:204});
  });
  await page.goto(origin+'/index.html?utm_medium=paid&utm_campaign=teachers.ad1');
  await page.getByRole('button',{name:'Allow measurement'}).click();
  const visit=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-measurement-session')));
  assert.equal(visit.campaign,'teachers.ad1');assert.equal(visit.source,'paid');
  await page.locator('#l1').fill('A design ready to order');
  await page.locator('#review-shirt').click();
  await page.locator('#continue-shirt').click();
  await page.getByRole('link',{name:'Create an account'}).click();
  await page.getByLabel('Your name').fill('Quick Human');
  await page.locator('#email-input').fill(user.email);
  await page.getByLabel('Password',{exact:true}).fill('a secure password');
  await page.getByLabel('Confirm password').fill('a secure password');
  const quick=page.locator('input[name="quick-profile"]');
  await quick.waitFor();assert.equal(await quick.isChecked(),true);
  await page.getByRole('button',{name:'Create my account'}).click();
  await page.getByRole('status').filter({hasText:'Check your inbox'}).waitFor();
  assert.equal(user.user_metadata.notai_quick_profile,true);
  assert.equal(staged.draft.review,true);
  user.email_confirmed_at=new Date().toISOString();
  await confirmed.goto(origin+'/account.html#'+new URLSearchParams({access_token:jwt,refresh_token:'test',token_type:'bearer',expires_in:'3600',type:'signup'}));
  await confirmed.waitForURL('**/index.html?design='+designId+'*');
  assert.equal(profile.network_visibility,'private');
  assert.equal(profile.handle,null);
  assert.equal(profile.full_name,'Quick Human');
  await confirmed.locator('#l1').waitFor();
  await confirmed.waitForFunction(()=>document.getElementById('l1').value==='A design ready to order');
  // A confirmation link in another browser has no local measurement permission.
  assert.equal(await confirmed.evaluate(()=>sessionStorage.getItem('notai-measurement-session')),null);
  assert.ok(!JSON.stringify(user.user_metadata).includes(visit.id));
  // The same verified user opening a new tab in the original browser keeps
  // their opted-in visit. No entry in the link, no second personal design.
  const tab=await phone.newPage();tab.on('pageerror',e=>errors.push(e.message));
  await tab.goto(origin+'/account.html#'+new URLSearchParams({access_token:jwt,refresh_token:'test',token_type:'bearer',expires_in:'3600',type:'signup'}));
  await tab.waitForFunction(()=>sessionStorage.getItem('notai-measurement-session')!==null);
  assert.deepEqual(await tab.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-measurement-session'))),visit);
  assert.equal(await tab.evaluate(()=>localStorage.getItem('notai-confirmation-measurement')),null);
  await tab.close();
  // New shopper signs in on the same phone. No live messages, orders or charges.
  await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});
  user.user_metadata={};staged=null;profile=null;
  let sends=0;
  await phone.route('**/api/signin-code',async r=>{
    assert.deepEqual(r.request().postDataJSON(),{email:user.email});
    sends++;await r.fulfill({status:204});
  });
  let purchase=null;
  const productId='40000000-0000-4000-8000-000000000017';
  await phone.route('**/api/shop-status',r=>r.fulfill({json:{ordering_open:true,shipping_minor:0}}));
  await phone.route('**/api/shirt-stock*',r=>r.fulfill({json:{stock:{[productId]:'available'}}}));
  await phone.route('**/api/checkout',r=>{purchase=r.request().postDataJSON();return r.fulfill({status:503,json:{error:'Fixture stopped before payment'}});});
  await phone.route('**/rpc/resume_my_shirt',r=>r.fulfill({json:{design_id:designId,review_revision:designId,size:staged.draft.size,style:staged.draft.style}}));
  await phone.route('**/rest/v1/design_revisions?*',r=>r.fulfill({json:{...staged.draft.design,id:designId,design_id:designId,revision_number:1}}));
  await phone.route('**/rest/v1/product_variants?*',r=>r.fulfill({json:[{id:productId,provider_product_id:71,product_name:'Shirt',size_key:'L',color_key:'black',currency:'USD',price_minor:2799}]}));
  await page.goto(origin+'/index.html?utm_medium=paid&utm_campaign=soccer.ad2');
  await page.getByRole('button',{name:'Allow measurement'}).click();
  const visitor=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-measurement-session')));
  await page.locator('#l1').fill('Signed in by email');
  await page.locator('#shirt-size').selectOption('L');
  await page.locator('#review-shirt').click();await page.locator('#continue-shirt').click();
  await page.getByRole('button',{name:'Use my password'}).click();
  await page.locator('#password').waitFor();
  await page.getByRole('button',{name:'Use an email code'}).click();
  await page.locator('#email-input').fill(user.email);
  await page.getByRole('button',{name:'Email me a code'}).click();
  await page.getByLabel('One-time code').fill('12345678');
  await page.getByRole('button',{name:'Verify and continue'}).click();
  await page.getByRole('status').filter({hasText:'latest one'}).waitFor();
  assert.equal(profile,null);assert.equal(staged,null);
  await page.getByLabel('One-time code').fill('00123456');
  await page.getByRole('button',{name:'Verify and continue'}).click();
  await page.getByLabel('Your name').fill('Code Shopper');
  assert.equal(staged.draft.review,true);assert.equal(staged.draft.size,'L');
  await page.getByRole('button',{name:'Save and continue'}).click();
  await page.waitForURL('**/checkout.html?revision='+designId+'*');
  await page.locator('#variant').waitFor({timeout:8000});
  assert.equal(await page.locator('#variant').inputValue(),productId);
  assert.match(await page.locator('.purchase-costs').innerText(),/Included/);
  await page.waitForFunction(()=>window.notaiGrowthReady===true);
  await page.locator('#confirm-proof').check();
  await page.getByRole('button',{name:'Continue to secure checkout'}).click();
  await page.getByText('Fixture stopped before payment').waitFor({timeout:6000});
  assert.equal(purchase.variant_id,productId);
  assert.equal(purchase.analytics_session,visitor.id);
  assert.equal(purchase.displayed_price_minor,2799);
  assert.equal(purchase.displayed_shipping_minor,0);
  assert.equal(staged.draft.design.line1,'Signed in by email');
  assert.ok(!JSON.stringify(purchase).includes('Signed in by email'));
  console.log('PASS: one-time code, selected variant, included shipping and opted-in campaign reach checkout without a live payment.');
  assert.equal(profile.full_name,'Code Shopper');assert.equal(profile.network_visibility,'private');
  assert.equal(sends,1);
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('notai-measurement-session')).campaign),'soccer.ad2');
  assert.deepEqual(errors,[]);
  console.log('PASS: phone scan and signup, email confirmation in a separate browser, profile completion, original design and size restored.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
