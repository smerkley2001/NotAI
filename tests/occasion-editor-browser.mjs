import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {chromium} from 'playwright';

const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
const christmas={
  id:'21e5ec93-5200-4fd8-b75b-000000000021',slug:'christmas',name:'Christmas',version:1,status:'published',
  description:'Wear a little Christmas cheer.',featured:true,colors:['#D83441'],garment_colors:['charcoal','black'],
  symbols:[{key:'tree',label:'Christmas tree',image:null},{key:'ribbon',label:'Ribbon',image:png}],
  starters:[{name:'A little merry',line1:'Here for the carols',line2:'and the cookies',icon_key:'tree',accent_color:'#D83441'}]
};
const server=createServer(async(req,res)=>{
  try{
    const {pathname}=new URL(req.url,'http://localhost');
    const file=await readFile(new URL('../dist'+(pathname==='/'?'/index.html':pathname),import.meta.url));
    const types={'.css':'text/css','.js':'text/javascript','.png':'image/png','.ttf':'font/ttf'};
    res.writeHead(200,{'Content-Type':types[extname(pathname)]||'text/html'}).end(file);
  }catch{res.writeHead(404).end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://*.supabase.co/**',r=>r.fulfill({json:[]}));
  await page.route('**/rest/v1/product_variants?*',r=>r.fulfill({json:['black','charcoal','white'].map(color_key=>({
    color_key,size_key:'M',provider_product_id:71,price_minor:2299,currency:'USD'
  }))}));
  const {symbols,starters,...summary}=christmas;
  await page.route('**/api/occasions*',r=>r.fulfill({json:r.request().url().includes('?slug=')?{occasion:christmas}:{occasions:[{...summary,starters:starters.slice(0,1)}]}}));
  const base='http://127.0.0.1:'+server.address().port;
  let consent=true;page.on('dialog',dialog=>dialog.type()!=='confirm'||consent?dialog.accept():dialog.dismiss());
  const events=[];
  await page.route('**/api/growth?**',route=>{
    const action=new URL(route.request().url()).searchParams.get('action');
    if(action==='status')return route.fulfill({json:{enabled:true}});
    if(action==='event'){events.push(route.request().postDataJSON().event);return route.fulfill({status:204});}
    return route.fulfill({status:404});
  });
  await page.goto(base+'/?ref=keep');
  const select=page.locator('#occasion-select'),feature=page.getByRole('button',{name:'Design for Christmas',exact:true});
  await feature.waitFor();
  assert.equal(await select.inputValue(),'');
  await page.getByRole('button',{name:'Allow measurement'}).click();
  const words=await page.locator('#l1').inputValue();
  await feature.click();
  await page.locator('.occasion-idea').first().waitFor();
  assert.equal(await select.inputValue(),christmas.id);
  assert.equal(await page.locator('#l1').inputValue(),words);
  const personalized=page.waitForRequest(r=>r.url().endsWith('action=event')&&r.postDataJSON().event==='personalized');
  await page.locator('.occasion-idea').first().click();
  await personalized;
  assert.ok(events.includes('design_started'));
  assert.ok(events.includes('idea_used'));
  assert.equal(await page.locator('#l1').inputValue(),christmas.starters[0].line1);
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion.slug),'christmas');
  assert.equal(await page.locator('#shirts .shirt[aria-label^="White" i]').isDisabled(),true);
  await page.getByRole('button',{name:'Ribbon',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion.symbol.image),png);
  assert.equal(await page.locator('#icons .selected').count(),0);
  assert.equal(await page.getByRole('button',{name:'Ribbon',exact:true}).evaluate(x=>x===document.activeElement),true);
  assert.ok(decodeURIComponent(await page.locator('#canonical-art').getAttribute('src')).includes(png));
  const compare=page.locator('#compare-colors');
  await compare.locator('summary').click();
  await compare.locator('[data-color=charcoal]').waitFor();
  assert.equal(await compare.getByRole('button').count(),2);
  assert.equal(await compare.locator('[data-color=white]').isVisible(),false);
  assert.ok(decodeURIComponent(await compare.locator('[data-color=charcoal] .mockup-art').getAttribute('src')).includes(png));
  await compare.locator('[data-color=charcoal]').click();
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion.symbol.image),png);
  await compare.locator('[data-color=black]').click();
  await page.locator('#l1').fill('My personal words');
  consent=false;
  await page.goto(base+'/?ref=keep&occasion=christmas&idea=0');
  await feature.waitFor();
  assert.equal(await page.locator('#l1').inputValue(),'My personal words');
  assert.equal(new URL(page.url()).search,'?ref=keep');
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion.symbol.image),png);
  await select.selectOption('');
  assert.equal(await select.inputValue(),christmas.id);
  consent=true;
  await select.selectOption('');
  assert.equal(await page.locator('#l1').inputValue(),'My personal words');
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion),undefined);
  await page.goto(base+'/occasions.html?slug=christmas');
  await page.getByRole('heading',{name:'Christmas',exact:true}).waitFor();
  await page.locator('.mockup-art').first().evaluate(img=>img.decode());
  for(const width of [320,390,1280]){
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.getByRole('link',{name:'Make this yours'}).click();
  await feature.waitFor();
  await page.locator('.occasion-idea').first().waitFor();
  assert.equal(await select.inputValue(),christmas.id);
  assert.equal(await page.locator('#l1').inputValue(),christmas.starters[0].line1);
  await page.getByRole('button',{name:'Ribbon',exact:true}).click();
  await page.locator('#icons .icon').first().click();
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion.symbol),undefined);
  assert.equal(await page.getByRole('button',{name:'Ribbon',exact:true}).getAttribute('aria-pressed'),'false');
  // A collection card reflects the customer's current font and allowed color.
  await page.locator('#font-cards label').filter({has:page.locator('input[value="Georgia"]')}).click();
  await page.locator('#browse-inspiration').click();
  const category=page.locator('#inspiration-category');
  await category.selectOption('collection:christmas');
  const card=page.locator('.inspiration-card').first();
  const sample=await card.locator('.mockup-art').getAttribute('src');
  assert.match(await card.locator('.shirt-photo').getAttribute('alt'),/Black/i);
  await card.getByRole('button').click();
  await page.waitForFunction(src=>document.querySelector('#canonical-art').getAttribute('src')===src,sample);
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().font),'Georgia');
  assert.equal(await select.inputValue(),christmas.id);
  await page.locator('#browse-inspiration').click();await category.selectOption('Pets');
  const everyday=page.getByRole('button',{name:'Use idea: Dog person'});
  const before=await page.evaluate(()=>window.notaiDesigner.read());
  consent=false;await everyday.click();
  assert.deepEqual(await page.evaluate(()=>window.notaiDesigner.read()),before);
  assert.equal(await page.locator('#inspiration-dialog').isVisible(),true);
  consent=true;await everyday.click();
  assert.equal(await select.inputValue(),'');
  assert.equal(await page.evaluate(()=>window.notaiDesigner.read().occasion),undefined);
  assert.equal(await page.locator('#everyday-starters').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: everyday and occasion editing, preserved referral query and drafts, collection proof and starter links');
}finally{
  await browser?.close();server.close();
}
