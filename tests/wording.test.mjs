import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/suggest.js';
import {wordingInput,wordingRequest,wordingSuggestions} from '../lib/wording.js';

const suggestions=[{line1:'Dad jokes on repeat',line2:'Soccer in my soul'},{line1:'My team calls me Dad',line2:'My jokes need practice'},{line1:'Proud dad, loud fan',line2:'Still working on my jokes'}];
const output=items=>({id:'resp_test',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({suggestions:items})}]}]});
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(body){this.body=body;return this;},end(){return this;}});
test('wording suggestions fit the shirt and reject missing, unsafe or unprintable text',()=>{
  assert.throws(()=>wordingInput({idea:'  '}));assert.throws(()=>wordingInput({idea:'x'.repeat(301)}));
  assert.throws(()=>wordingInput({idea:'Dad',font_key:'missing'}));
  const input=wordingInput({idea:'  Soccer dad ',occasion:'Christmas'});assert.equal(input.idea,'Soccer dad');
  const request=wordingRequest(input,'test-model');assert.equal(request.store,false);assert.equal(request.text.format.strict,true);
  assert.equal(request.text.format.schema.properties.suggestions.maxItems,3);assert.match(request.input,/Christmas/);
  assert.deepEqual(wordingSuggestions(output(suggestions),'modern'),suggestions);
  for(const line of ['', 'x'.repeat(33), 'hello\nworld', 'hello\u200b', '\u{1f600}'])assert.throws(()=>wordingSuggestions(output([{line1:line,line2:'okay'},...suggestions.slice(1)]),'modern'));
  assert.throws(()=>wordingSuggestions(output(suggestions.slice(1)),'modern'));
  assert.throws(()=>wordingSuggestions({output:[{content:[{type:'refusal'}]}]},'modern'),e=>e.status===422);
});
test('wording endpoint enforces sign-in, quota and preview isolation; failures close reservations',async()=>{
  const names=['OPENAI_API_KEY','NOTAI_WRITING_MODEL','NOTAI_AI_WRITING_ENABLED','SUPABASE_SERVICE_ROLE_KEY','VERCEL_ENV','NOTAI_PREVIEW_WRITES','SUPABASE_URL'];
  const old=Object.fromEntries(names.map(n=>[n,process.env[n]]));const originalFetch=globalThis.fetch;
  Object.assign(process.env,{OPENAI_API_KEY:'test-key',NOTAI_WRITING_MODEL:'gpt-4.1-mini',NOTAI_AI_WRITING_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'test-server-key',VERCEL_ENV:'production'});
  let calls=[],mode='okay',finishes=[];
  globalThis.fetch=async(url,init={})=>{
    url=String(url);calls.push(url);
    if(url.includes('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-000000000081',is_anonymous:mode==='anonymous'});
    if(url.includes('/rpc/reserve_ai')){
      if(mode==='daily')return Response.json({code:'PT429'},{status:429});
      if(mode==='quota'||mode==='profile')return Response.json({code:mode==='quota'?'P0001':'42501',message:'denied'},{status:400});
      return Response.json(null);
    }
    if(url.includes('/rpc/finish_ai')){finishes.push(JSON.parse(init.body));return Response.json(null);}
    if(url.includes('api.openai.com')){
      const payload=JSON.parse(init.body);assert.equal(payload.model,'gpt-4.1-mini');assert.equal(payload.store,false);assert.match(payload.input,/Christmas/);
      if(mode==='provider')return Response.json({error:{message:'private provider detail'}},{status:429});
      if(mode==='timeout')throw Object.assign(new Error('secret detail'),{name:'TimeoutError'});
      if(mode==='bad')return Response.json(output([]));
      return Response.json(output(suggestions));
    }
    throw new Error('Unexpected call '+url);
  };
  const invoke=async(method='POST',headers={authorization:'Bearer test-token'},body={idea:'Soccer dad',occasion:'Christmas'})=>{const r=response();await handler({method,headers,body},r);return r;};
  try{
    assert.equal((await invoke('GET')).body.available,true);
    assert.equal((await invoke('POST',{})).code,401);assert.equal(calls.length,0);
    mode='anonymous';assert.equal((await invoke()).code,401);mode='okay';
    assert.equal((await invoke('POST',undefined,{idea:''})).code,400);assert.ok(!calls.some(u=>u.includes('reserve_ai')));
    for(const [kind,status] of [['quota',429],['daily',429],['profile',403]]){mode=kind;calls=[];assert.equal((await invoke()).code,status);assert.equal(finishes.length,0);assert.ok(!calls.some(u=>u.includes('api.openai.com')));}
    mode='okay';calls=[];const r=await invoke();assert.equal(r.code,200);assert.deepEqual(r.body.suggestions,suggestions);assert.equal(r.headers['Cache-Control'],'no-store');assert.equal(finishes.length,1);assert.deepEqual(finishes[0].p_suggestions,suggestions);
    assert.ok(calls.findIndex(u=>u.includes('reserve_ai'))<calls.findIndex(u=>u.includes('api.openai.com')));
    for(const kind of ['provider','timeout','bad']){mode=kind;finishes=[];const r=await invoke();assert.equal(r.code,503);assert.doesNotMatch(r.body.error,/private|secret/);assert.equal(finishes.length,1);assert.equal(finishes[0].p_suggestions,null);}
    process.env.VERCEL_ENV='preview';delete process.env.NOTAI_PREVIEW_WRITES;calls=[];
    assert.equal((await invoke('GET')).body.available,false);assert.equal((await invoke()).code,503);assert.ok(!calls.some(u=>u.includes('reserve_ai')));
  }finally{globalThis.fetch=originalFetch;for(const n of names)if(old[n]===undefined)delete process.env[n];else process.env[n]=old[n];}
});
