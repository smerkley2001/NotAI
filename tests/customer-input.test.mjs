import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {customerText} from '../src/customer-text.js';
import {validateProfile} from '../src/profile.js';
import {validateDesign} from '../src/design-model.js';
import {artwork} from '../src/proof.js';
import {iconSvg} from '../src/icons-svg.js';
import {checkoutInput,paymentInput,requestFields,stockInput} from '../lib/request-input.js';
import {eventValues} from '../lib/growth-measurement.js';
import {customerMessage} from '../lib/customer-email.js';
import {shipmentMessage} from '../lib/shipment-email.js';
import {scriptData} from '../lib/markup.js';
import {previewFields} from '../lib/preview-images.js';
import csp from '../api/csp-report.js';
import checkout from '../api/checkout.js';
import payment from '../api/order-payment.js';
import help from '../api/order-help.js';
import stock from '../api/shirt-stock.js';
import qr from '../api/qr.js';

const odd=['\u200b','\u00a0','\u0301','\u2800','\u2066text','a\u202eb','\tname','hey\u0000','\ud800','\ufefftitle'];
test('customer fields keep natural names, plain punctuation and paragraphs with explicit limits',()=>{
  for(const name of ['O’Neill & Sons','عمر','李小龍','शिवानी','Zoë','Αλέξης'])assert.equal(customerText('profile',name),name);
  for(const example of ['علی\u200cرضا','❤️','👩‍💻','अन्‍न'])assert.equal(customerText('gift',example),example);
  for(const example of ['\ufe0f','\u200d','a\u200db','x\ufe0f'])assert.throws(()=>customerText('gift',example));
  assert.equal(customerText('profile',"  Jose\u0301 O'Neil  "),"José O'Neil");
  for(const field of ['help','gift','story','shirt','review','idea']){
    assert.equal(customerText(field,' A\r\n\r\nB & C '),'A\n\nB & C');
  }
  for(const field of ['profile','alias','occasion'])assert.throws(()=>customerText(field,'A\nB'));
  for(const kind of ['gift','shirt','alias','review','occasion'])assert.equal(customerText(kind,''),'');
  for(const kind of ['profile','story','help','decision','idea'])assert.throws(()=>customerText(kind,''));
  for(const [kind,n] of Object.entries({profile:200,alias:60,story:600,shirt:1000,gift:500,help:600,review:300,decision:300,idea:300,occasion:120})){
    assert.equal(customerText(kind,'文'.repeat(n)),'文'.repeat(n));
    for(const value of [...odd,'a'.repeat(n+1),{},['hidden'],false,null])assert.throws(()=>customerText(kind,value),e=>e.status===400);
  }
  assert.throws(()=>validateProfile({full_name:['Example'],handle:'example',network_visibility:'public'}));
  assert.throws(()=>validateProfile({full_name:'Example',handle:['example'],network_visibility:'public'}));
});

const design={line1:'A & B < C',line2:'"Hello"',font_key:'modern',icon_key:'star',accent_color:'#112233',shirt_color:'black'};
test('treat data as text in artwork, server page JSON and both types of email',()=>{
  const proof=artwork(design);
  assert.ok(proof.includes('A &amp; B &lt; C'));assert.ok(!proof.includes(design.line1));
  for(const key of ['font_key','icon_key','accent_color','shirt_color'])assert.throws(()=>validateDesign({...design,[key]:[design[key]]}));
  assert.throws(()=>iconSvg(['star']));assert.throws(()=>iconSvg('star',['#112233']));
  const message='<b>Sam & Lee</b> "Hi"';
  const data=scriptData({message});
  assert.ok(!/[<>&]/.test(data));assert.deepEqual(JSON.parse(data),{message});
  const base={email:'buyer@example.invalid',order_number:1,order_id:randomUUID()};
  const packageMail=shipmentMessage({...base,carrier:message,tracking_number:'123'});
  const orderMail=customerMessage({...base,eligible:true,kind:'story_invite',unsubscribe_token:randomUUID()},message);
  for(const mail of [packageMail,orderMail]){
    assert.ok(mail.text.includes(message));assert.ok(!mail.html.includes(message));
    assert.ok(mail.html.includes('&lt;b&gt;Sam &amp; Lee&lt;/b&gt; &quot;Hi&quot;'));
  }
});

test('untrusted request shapes are checked before a selection or quote is used',()=>{
  const purchase={revision_id:randomUUID(),variant_id:randomUUID(),request_key:randomUUID(),quantity:1,proof_confirmed:true,
    displayed_price_minor:2499,displayed_shipping_minor:0,use_credit:false,gift:null};
  const read=body=>checkoutInput({body});
  assert.deepEqual(read(JSON.stringify(purchase)),purchase);
  assert.deepEqual(read({...purchase,analytics_session:'unavailable'}),purchase);
  for(const body of [null,[],false,'bad JSON',JSON.stringify([purchase]),...[
    {price:1},{use_credit:'yes'},{quantity:'2'},{quantity:11},{proof_confirmed:1},{gift:[]},
    {replaces:'no'},{referral:42},{displayed_price_minor:null},{displayed_shipping_minor:-1},{revision_id:[purchase.revision_id]}
  ].map(change=>({...purchase,...change}))])assert.throws(()=>read(body),e=>e.status===400);
  assert.throws(()=>requestFields({headers:{'content-type':'text/plain'},body:purchase},Object.keys(purchase)),e=>e.status===415);
  const order={order_id:randomUUID(),action:'replace',price_quote:{old_items:2499,new_items:2599,old_shipping:0,new_shipping:0,currency:'USD'}};
  assert.deepEqual(paymentInput({body:order}),order);
  for(const value of ['12',false,{},-1,25.95])assert.throws(()=>paymentInput({body:{...order,price_quote:{...order.price_quote,new_items:value}}}));
  assert.equal(stockInput({color:'royal',product:'12'}).color,'royal');
  for(const query of [{product:'12x'},{color:['royal']},{product:'71.0'},{variant:'other'},{color:'unknown'}])
    assert.throws(()=>stockInput(query));
  const analytics=eventValues({event:'visit',session_id:randomUUID(),device:'mobile',source:'direct',style:[12],color:['black']});
  assert.equal(analytics.style,null);assert.equal(analytics.color,null);
  const preview={shirtColor:'black',font:'Arial',accent:'#123456',line1:'A',line2:'',symbol:'⭐',artworkDataUrl:'pixels'};
  assert.equal(previewFields(preview),preview);
  for(const change of [{symbol:'unknown'},{accent:['#123456']},{photoConsent:'yes'},{shirtColor:['black']},{personalPhotoDataUrl:{}}])
    assert.throws(()=>previewFields({...preview,...change}));
});

test('only frame restrictions are enforced while browser policy reports stay private and bounded',async t=>{
  const config=JSON.parse(await readFile('vercel.json','utf8'));
  const headers=Object.fromEntries(config.headers[0].headers.map(h=>[h.key,h.value]));
  const policy=headers['Content-Security-Policy-Report-Only'];
  assert.equal(headers['Content-Security-Policy'],"frame-ancestors 'none'");
  assert.match(policy,/script-src 'self'; script-src-attr 'none'/);assert.match(policy,/object-src 'none'/);
  assert.match(policy,/report-uri \/api\/csp-report; report-to notai-csp/);
  assert.equal(headers['Reporting-Endpoints'],'notai-csp="/api/csp-report"');
  const logs=[];t.mock.method(console,'warn',(...labels)=>logs.push(labels));
  const send=async(mime,body,stream=false)=>{
    const req=stream?Readable.from([Buffer.from(body)]):{body};
    req.method='POST';req.headers={'content-type':mime};
    const res={status(n){this.code=n;return this;},end(){},setHeader(){}};
    await csp(req,res);return res.code;
  };
  const url='https://example.invalid/order?private=do-not-store';
  const old=JSON.stringify({'csp-report':{disposition:'report','document-uri':url,'blocked-uri':url,'effective-directive':'img-src'}});
  assert.equal(await send('application/csp-report',old,true),204);
  assert.equal(await send('application/csp-report',old),204);
  assert.equal(await send('application/reports+json',[{type:'csp-violation',url,body:{effectiveDirective:'script-src-elem',blockedURL:'inline',sample:url,disposition:'report'}}]),204);
  assert.equal(await send('application/csp-report',{'csp-report':{disposition:'report','effective-directive':url}}),204);
  assert.equal(await send('text/plain',old),415);
  assert.equal(await send('application/csp-report','{} '.repeat(12000)),413);
  assert.equal(await send('application/csp-report','broken'),400);
  assert.deepEqual(logs,[['NotAI CSP report-only','img-src','resource'],['NotAI CSP report-only','script-src-elem','inline']]);
});

test('customer handlers reject malformed inputs before contacting any order or provider service',async t=>{
  const env={NOTAI_CHECKOUT_ENABLED:'true',VERCEL_ENV:'test',SUPABASE_SERVICE_ROLE_KEY:'test-service'};
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const calls=[];
  t.mock.method(globalThis,'fetch',async url=>{
    calls.push(String(url));
    if(String(url).includes('/auth/v1/user'))return Response.json({id:randomUUID(),is_anonymous:false});
    throw Error('Unexpected service call');
  });
  const check=async(handler,body,query)=>{
    const req={method:query?'GET':'POST',headers:{authorization:'Bearer fixture-token','content-type':'application/json'},body,query};
    const res={setHeader(){},status(value){this.code=value;return this;},json(value){this.body=value;},end(){}};
    await handler(req,res);
    assert.equal(res.code,400);assert.equal(typeof res.body.error,'string');
  };
  await check(checkout,'invalid JSON');
  await check(payment,{order_id:[randomUUID()],action:'refresh'});
  await check(help,{order_id:randomUUID(),reason:'delivery',message:'\u200b'});
  await check(stock,null,{color:['black']});
  await check(qr,null,{token:['a'.repeat(32)]});
  assert.equal(calls.length,3);assert.ok(calls.every(u=>u.includes('/auth/v1/user')));
});
