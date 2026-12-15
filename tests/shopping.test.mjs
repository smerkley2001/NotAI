import {landingOccasion,publicCatalog} from '../lib/landing-occasion.js';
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
