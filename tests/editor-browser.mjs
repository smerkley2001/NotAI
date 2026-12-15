import {imageBlob} from '../lib/preview-images.js';
import {spawn} from 'node:child_process';import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';import {chromium} from 'playwright';
async function checkShirtPlacement(page, width) {
  await page.setViewportSize({width, height: 900});
  await page.locator('#frontBtn').click();
  const front = await page.locator('#canonical-art').evaluate(async art => {
    const photo = document.getElementById('shirtPhoto');
    await Promise.all([art.decode(), photo.decode()]);
    const shirt = photo.closest('.tee').getBoundingClientRect();
    const print = art.getBoundingClientRect();
    const frame = photo.closest('.stage').getBoundingClientRect();

    // Measure visible ink because the proof includes a transparent margin.
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(art, 0, 0, canvas.width, canvas.height);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const isInk = (v, i) => i % 4 === 3 && v > 64;
    const inkY = i => (print.top - shirt.top +
      Math.floor(i / (4 * canvas.width)) / canvas.height * print.height) / shirt.height;
    return {
      firstInk: inkY(pixels.findIndex(isInk)), lastInk: inkY(pixels.findLastIndex(isInk)),
      center: (print.left + print.width / 2 - shirt.left) / shirt.width,
      topGutter: shirt.top - frame.top, bottomGutter: frame.bottom - shirt.bottom
    };
  });
  assert.ok(front.firstInk > 0.42 && front.firstInk < 0.50, 'Headline sits below the front collar');
  assert.ok(front.lastInk > 0.60 && front.lastInk < 0.75, 'Symbol stays on the torso');
  assert.ok(Math.abs(front.center - 0.5) < 0.025, 'Print is centered on the chest');
  for (const gutter of [front.topGutter, front.bottomGutter]) {
    assert.ok(gutter >= -1 && gutter <= 16, 'Full photo fits closely inside the frame');
  }

  await page.locator('#backBtn').click();
  assert.equal(await page.locator('#canonical-art').isVisible(), false);
  const back = await page.locator('#back').boundingBox();
  const shirt = await page.locator('.tee').boundingBox();
  assert.ok(back.y > shirt.y + shirt.height * 0.31, 'Back print clears the collar');
  assert.ok(back.y + back.height < shirt.y + shirt.height * 0.78, 'Back print fits the shirt');
  await page.locator('#frontBtn').click();
  assert.equal(await page.locator('#back').isVisible(), false);
}

const server=spawn('python3',['-m','http.server','4183','--bind','127.0.0.1','--directory','dist']);await new Promise(r=>setTimeout(r,400));const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium',args:['--no-sandbox']});
try{const page=await browser.newPage({viewport:{width:390,height:844}});const errors=[];page.on('pageerror',e=>errors.push(e.message));const user={id:'00000000-0000-4000-8000-000000000081',email:'test@example.invalid',is_anonymous:false};const jwt=Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')+'.test';await page.addInitScript(({user,jwt})=>localStorage.setItem('sb-dompwdardnqvmoncawrk-auth-token',JSON.stringify({access_token:jwt,refresh_token:'test',expires_at:Math.floor(Date.now()/1000)+3600,user})),{user,jwt});await page.route('https://dompwdardnqvmoncawrk.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));let calls=0,release,fail=false,lastRequest;const image='data:image/png;base64,'+(await readFile('shirt-charcoal-front.png')).toString('base64');await page.route('**/api/generate-preview',async r=>{calls++;lastRequest=r.request().postDataJSON();await new Promise(resolve=>release=resolve);await r.fulfill({status:fail?503:200,contentType:'application/json',body:JSON.stringify(fail?{error:'API key detail must not reach the interface'}:{image})});});
await page.goto('http://127.0.0.1:4183/');
for (const width of [1440, 320, 390]) await checkShirtPlacement(page, width);
const designHeight = (await page.locator('.stage').boundingBox()).height;
await page.locator('#aiPreviewBtn').click();await page.waitForFunction(()=>!document.getElementById('aiProgress').hidden);while(!release)await page.waitForTimeout(30);assert.equal(await page.locator('.tee').isVisible(),false);
assert.ok(Math.abs((await page.locator('.stage').boundingBox()).height - designHeight) < 2, 'Loading preserves photo height');
await page.locator('#designView').click();assert.equal(await page.locator('.tee').isVisible(),true);release();await page.waitForFunction(()=>document.getElementById('aiStatus').textContent.includes('is ready'));assert.equal(await page.locator('#aiImage').isVisible(),true);
assert.ok(Math.abs((await page.locator('.stage').boundingBox()).height - designHeight) < 2, 'AI result preserves photo height');
await page.locator('#designView').click();await page.locator('#aiPreviewBtn').click();assert.equal(calls,1);assert.equal(await page.locator('#aiImage').isVisible(),true);await page.locator('#designView').click();await page.locator('#l1').fill('A new design');assert.equal(await page.locator('#aiView').isDisabled(),true);assert.equal(await page.locator('#aiImage').isVisible(),false);
release=null;await page.locator('#aiPreviewBtn').click();while(!release)await page.waitForTimeout(30);await page.locator('#designView').click();await page.locator('#l2').fill('Changed while generating');release();await page.waitForFunction(()=>document.getElementById('aiStatus').textContent.includes('changed while'));assert.equal(await page.locator('#aiImage').isVisible(),false);fail=true;release=null;await page.locator('#aiPreviewBtn').click();while(!release)await page.waitForTimeout(30);release();await page.waitForFunction(()=>document.getElementById('aiStatus').textContent.includes('temporarily unavailable'));assert.equal(await page.locator('.tee').isVisible(),true);assert.doesNotMatch(await page.locator('#aiStatus').innerText(),/API key/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);
fail=false;release=null;await page.locator('#personal-preview summary').click();await page.locator('#personal-photo').setInputFiles('shirt-charcoal-front.png');await page.waitForFunction(()=>document.getElementById('photo-status').textContent.includes('Photo ready'));await page.locator('#aiPreviewBtn').click();assert.match(await page.locator('#photo-status').innerText(),/consent/);await page.locator('#photo-consent').check();
await page.locator('#personal-photo').setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('unreadable')});
await page.getByText(/No photo selected\./).waitFor();
assert.equal(await page.locator('#photo-consent').isChecked(),false);
assert.equal(await page.locator('#photo-consent').isDisabled(),true);
assert.equal(await page.locator('#photo-thumb').getAttribute('src'),null);
await page.locator('#personal-photo').setInputFiles('shirt-charcoal-front.png');
await page.getByText(/Photo ready/).waitFor();
assert.equal(await page.locator('#photo-consent').isChecked(),false);
await page.locator('#photo-consent').check();await page.locator('#aiPreviewBtn').click();while(!release)await page.waitForTimeout(30);assert.match(lastRequest.personalPhotoDataUrl,/^data:image\/jpeg/);assert.equal(imageBlob(lastRequest.personalPhotoDataUrl,600000).type,'image/png');assert.equal(lastRequest.photoConsent,true);assert.equal(lastRequest.baseImageDataUrl,null);assert.equal(await page.evaluate(()=>Object.values(localStorage).some(x=>x.includes('data:image/'))),false);release();await page.waitForFunction(()=>!document.getElementById('download-preview').hidden);await page.locator('#remove-photo').click();assert.equal(await page.locator('#download-preview').isVisible(),false);assert.equal(await page.locator('#photo-thumb').getAttribute('src'),null);assert.deepEqual(errors,[]);
await page.screenshot({path:'/tmp/notai-editor-mobile.png',fullPage:true});await page.setViewportSize({width:1440,height:1000});await page.screenshot({path:'/tmp/notai-editor-desktop.png',fullPage:true});console.log('PASS: one preview stage, progress, view switching, cached result, change invalidation, in-flight stale result rejection, safe errors, mobile width; no paid API calls');
}finally{await browser.close();server.kill();}
