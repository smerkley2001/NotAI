import {landingOccasion,publicCatalog,landingOffer} from '../lib/landing-occasion.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {templates,collectionPath,campaignDesign} from '../src/collections.js';
import {collectionHtml} from '../lib/collection-page.js';
import {occasionValues} from '../api/occasions.js';
import {validateDesign} from '../src/design-model.js';
import {matchFit} from '../src/fit-match.js';
import {measuredValues} from '../lib/growth-measurement.js';

test('campaign starters work in both the designer and owner editor, with safe metadata',()=>{
 for(const template of templates){
   const row=occasionValues({...template,status:'published',featured:false});
   assert.equal(row.starters.length,3);
   for(const idea of template.starters)validateDesign(campaignDesign(idea));
   const html=collectionHtml({...template,description:'</script><script>unwanted</script>'});
   assert.ok(!html.includes('<script>unwanted'));
   assert.ok(html.includes('collection='+template.slug+'&amp;idea=0'));
 }
 assert.equal(collectionPath('christmas'),'/christmas');assert.equal(collectionPath('school-days'),'/c/school-days');
});
test('fit uses both measurements, refuses invalid dimensions and distinguishes distant matches',()=>{
 const rows=['S','M','L'].map((size_key,i)=>({size_key,measurements:{'Width (in)':18+i*2,'Length (in)':28+i}}));
 const result=matchFit(rows.reverse(),20,29);
 assert.equal(result.best.row.size_key,'M');assert.equal(result.smaller.row.size_key,'S');assert.equal(result.larger.row.size_key,'L');
 assert.equal(matchFit(rows,0,0),null);assert.equal(matchFit(rows,NaN,25),null);
 assert.equal(matchFit([{size_key:'S',measurements:{'Width (in)':18}}],18,30),null);
 assert.equal(matchFit(rows,33,29).outside,true);
});
test('only campaign pages and curated ideas can become measurement identifiers',async()=>{
 const event={session_id:randomUUID(),device:'desktop',source:'paid',event:'visit'};
 const store={from:()=>({select(){return this;},eq(){return this;},maybeSingle(){return {data:null};}})};
 assert.equal((await measuredValues({...event,campaign:'dog-lovers.ad23'},store)).campaign,'dog-lovers.ad23');
 for(const campaign of ['full name','private-draft','token@user.com','soccer.ad3212','phone:123']){
  assert.equal((await measuredValues({...event,campaign},store)).campaign,undefined);
 }
 event.event='idea_used';
 assert.equal((await measuredValues({...event,idea_key:'idea-1'},store)).idea_key,'idea-1');
 assert.equal((await measuredValues({...event,idea_key:'c:unpublished:1:1'},store)).idea_key,undefined);
 assert.equal((await measuredValues({...event,idea_key:'private-draft'},store)).idea_key,undefined);
});

test('locked previews request only public collections without forwarded credentials',async t=>{
 const previous={...process.env},calls=[];
 t.after(()=>{for(const k of ['VERCEL_ENV','SUPABASE_SERVICE_ROLE_KEY'])if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];});
 process.env.VERCEL_ENV='preview';delete process.env.SUPABASE_SERVICE_ROLE_KEY;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  calls.push(url.href);assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
  const slug=url.searchParams.get('slug');
  if(slug==='teachers')return new Response(null,{status:404});
  return Response.json(slug?{occasion:{slug,status:slug==='christmas'?'published':'draft'}}:{occasions:[{status:'draft'},{status:'published'}]});
 });
 assert.equal((await landingOccasion('christmas')).slug,'christmas');
 assert.equal(await landingOccasion('teachers'),undefined);
 assert.equal(await landingOccasion('draft'),undefined);
 assert.equal((await publicCatalog()).occasions.length,1);
 await assert.rejects(publicCatalog('test&manage=1'),/Invalid/);
 assert.equal(calls.length,4);
 assert.equal(calls[0],'https://www.notaijusti.com/api/occasions?slug=christmas');
 process.env.VERCEL_ENV='production';await assert.rejects(publicCatalog(),/disabled/);
});

test('landing prices reflect only confirmed pricing and the current shipping setting',()=>{
 const page=templates[0];
 assert.match(collectionHtml(page,{price:2599,shipping:0}),/From \$25\.99.*U\.S\. shipping included/);
 const paid=collectionHtml(page,{price:2799,shipping:599});
 assert.match(paid,/\$5\.99 U\.S\. shipping per order/);
 assert.doesNotMatch(paid,/shipping included/);
 for(const quote of [null,{price:2599,shipping:null},{price:-1,shipping:0}])
   assert.doesNotMatch(collectionHtml(page,quote),/shipping included|From \$/);
 assert.doesNotMatch(collectionHtml({...page,id:1,status:'archived'},{price:2599,shipping:0}),/shipping included|Make this shirt yours/);
});

test('only a matching confirmed account in the opted-in browser resumes the visit, once and within 24 hours',async t=>{
 const storage=()=>{
   const store=new Map();
   return {getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 };
 const globals={window:{},location:{search:''},localStorage:storage(),sessionStorage:storage()};
 for(const [key,value] of Object.entries(globals)){
   const previous=Object.getOwnPropertyDescriptor(globalThis,key);
   Object.defineProperty(globalThis,key,{value,configurable:true});
   t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key];});
 }
 const {rememberMeasurement,resumeMeasurement,clearMeasurementSession}=await import('../src/growth-client.js');
 const session='notai-measurement-session',pending='notai-confirmation-measurement',consent='notai-measurement-consent';
 const user={id:randomUUID(),email_confirmed_at:new Date().toISOString()};
 const visit={id:randomUUID(),at:Date.now(),device:'mobile',source:'paid',campaign:'teachers.ad1'};
 sessionStorage.setItem(session,JSON.stringify(visit));
 await rememberMeasurement(user.id);assert.equal(localStorage.getItem(pending),null);
 localStorage.setItem(consent,'yes');await rememberMeasurement(user.id);
 assert.ok(localStorage.getItem(pending));assert.ok(!localStorage.getItem(pending).includes(user.id));
 sessionStorage.removeItem(session);
 await resumeMeasurement({id:user.id});await resumeMeasurement({...user,id:randomUUID()});
 assert.equal(sessionStorage.getItem(session),null);
 await resumeMeasurement(user);
 assert.deepEqual(JSON.parse(sessionStorage.getItem(session)),visit);assert.equal(localStorage.getItem(pending),null);
 await rememberMeasurement(user.id);sessionStorage.removeItem(session);localStorage.setItem(consent,'no');
 await resumeMeasurement(user);assert.equal(sessionStorage.getItem(session),null);assert.equal(localStorage.getItem(pending),null);
 localStorage.setItem(consent,'yes');
 sessionStorage.setItem(session,JSON.stringify({...visit,at:Date.now()-86400001}));
 await rememberMeasurement(user.id);assert.equal(localStorage.getItem(pending),null);
 clearMeasurementSession();assert.equal(sessionStorage.getItem(session),null);
});

test('campaign offers use active variants for the collection and disappear when ordering closes',async t=>{
 const backup={...process.env};
 const env={SUPABASE_URL:'https://shop.example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',STRIPE_SECRET_KEY:'sk_test_fixture',
   STRIPE_WEBHOOK_SECRET:'fixture',VERCEL_ENV:'test',NOTAI_CHECKOUT_ENABLED:'true'};
 t.after(()=>{for(const key of Object.keys(env)){if(key in backup)process.env[key]=backup[key];else delete process.env[key];}});
 Object.assign(process.env,env);
 let open=true,shipping=0,price=2599;
 const reads=[];
 t.mock.method(globalThis,'fetch',async input=>{
   const url=new URL(input.url||input);reads.push(url);
   if(url.pathname.endsWith('/shop_settings'))return Response.json({ordering_open:open,shipping_minor:shipping});
   return Response.json(price?[{price_minor:price}]:[]);
 });
 const page={...templates[0],garment_colors:['black','red']};
 assert.deepEqual(await landingOffer(page),{price:2599,shipping:0});
 const query=reads.find(u=>u.pathname.endsWith('/product_variants')).searchParams;
 assert.equal(query.get('active'),'eq.true');
 assert.equal(query.get('color_key'),'in.(black,red)');
 assert.equal(query.get('currency'),'eq.USD');
 assert.equal(query.get('order'),'price_minor.asc');assert.equal(query.get('limit'),'1');
 shipping=499;assert.deepEqual(await landingOffer(page),{price,shipping});
 open=false;assert.equal(await landingOffer(page),null);
 open=true;price=null;assert.equal(await landingOffer(page),null);
 price=2599;process.env.NOTAI_CHECKOUT_ENABLED='owner';assert.equal(await landingOffer(page),null);
});
