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
  assert.equal(request.reasoning,undefined);
  const luna=wordingRequest(input,'gpt-6-luna');
  assert.deepEqual(luna.reasoning,{effort:'none'});assert.equal(luna.max_output_tokens,700);
  assert.deepEqual(luna.text,request.text);assert.equal(luna.tools,undefined);
  assert.deepEqual(wordingSuggestions(output(suggestions),'modern'),suggestions);
  const reply=output(suggestions);
  reply.output.unshift({type:'reasoning',summary:[]});
  assert.deepEqual(wordingSuggestions(reply,'modern'),suggestions);
  for(const status of ['incomplete','failed',undefined])assert.throws(()=>wordingSuggestions({...reply,status},'modern'),e=>e.status===503);
  reply.output[1].status='incomplete';
  assert.throws(()=>wordingSuggestions(reply,'modern'),e=>e.status===503);
  for(const line of ['', 'x'.repeat(33), 'hello\nworld', 'hello\u200b', '\u{1f600}'])assert.throws(()=>wordingSuggestions(output([{line1:line,line2:'okay'},...suggestions.slice(1)]),'modern'));
  assert.throws(()=>wordingSuggestions(output(suggestions.slice(1)),'modern'));
  for(const repeated of [
    suggestions[0],{line1:'DAD jokes',line2:'on repeat! Soccer in my soul.'},
    {line1:'Not AI',line2:'Just I'},{line1:'Fan of NOT A.I.,',line2:'Just I! Forever'},
  ])assert.throws(()=>wordingSuggestions(output([suggestions[0],repeated,suggestions[2]]),'modern'),e=>e.status===503);
  const distinct=[{line1:'Café fan',line2:'Here to play'},{line1:'Café fan',line2:'Here to coach'},{line1:'Not AI',line2:'Just independent'}];
  assert.deepEqual(wordingSuggestions(output(distinct),'modern'),distinct);
  assert.throws(()=>wordingSuggestions(output([...distinct.slice(0,2),{line1:'Cafe\u0301',line2:'FAN here to play!'}]),'modern'));
  assert.throws(()=>wordingSuggestions({output:[{content:[{type:'refusal'}]}]},'modern'),e=>e.status===422);
});
test('wording endpoint enforces sign-in, quota and preview isolation; failures close reservations',async()=>{
  const names=['OPENAI_API_KEY','NOTAI_WRITING_MODEL','NOTAI_AI_WRITING_ENABLED','SUPABASE_SERVICE_ROLE_KEY','VERCEL_ENV','NOTAI_PREVIEW_WRITES','SUPABASE_URL'];
  const old=Object.fromEntries(names.map(n=>[n,process.env[n]]));const originalFetch=globalThis.fetch;
  Object.assign(process.env,{OPENAI_API_KEY:'test-key',NOTAI_WRITING_MODEL:'gpt-6-luna',NOTAI_AI_WRITING_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'test-server-key',VERCEL_ENV:'production'});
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
      const payload=JSON.parse(init.body);assert.equal(payload.model,'gpt-6-luna');assert.equal(payload.store,false);assert.match(payload.input,/Christmas/);
      assert.equal(init.redirect,'error');assert.equal(init.cache,'no-store');assert.ok(init.signal instanceof AbortSignal);
      assert.deepEqual(payload.reasoning,{effort:'none'});assert.equal(payload.max_output_tokens,700);
      if(mode==='partial')return Response.json({...output(suggestions),status:'incomplete'});
      if(mode==='provider')return Response.json({error:{message:'private provider detail'}},{status:429});
      if(mode==='timeout')throw Object.assign(new Error('secret detail'),{name:'TimeoutError'});
      if(mode==='bad')return Response.json(output([]));
      if(mode==='duplicates')return Response.json(output(Array(3).fill(suggestions[0])));
      if(mode==='branding')return Response.json(output([...suggestions.slice(0,2),{line1:'Not AI',line2:'Just I'}]));
      return Response.json(output(suggestions));
    }
    throw new Error('Unexpected call '+url);
  };
  const invoke=async(method='POST',headers={authorization:'Bearer test-token'},body={idea:'Soccer dad',occasion:'Christmas'})=>{const r=response();await handler({method,headers,body},r);return r;};
  try{
    const model=process.env.NOTAI_WRITING_MODEL;
    process.env.NOTAI_WRITING_MODEL='  ';
    assert.equal((await invoke('GET')).body.available,false);
    process.env.NOTAI_WRITING_MODEL=model;
    assert.equal((await invoke('GET')).body.available,true);
    assert.equal((await invoke('POST',{})).code,401);assert.equal(calls.length,0);
    mode='anonymous';assert.equal((await invoke()).code,401);mode='okay';
    assert.equal((await invoke('POST',undefined,{idea:''})).code,400);assert.ok(!calls.some(u=>u.includes('reserve_ai')));
    for(const [kind,status] of [['quota',429],['daily',429],['profile',403]]){mode=kind;calls=[];assert.equal((await invoke()).code,status);assert.equal(finishes.length,0);assert.ok(!calls.some(u=>u.includes('api.openai.com')));}
    mode='okay';calls=[];const r=await invoke();assert.equal(r.code,200);assert.deepEqual(r.body.suggestions,suggestions);assert.equal(r.headers['Cache-Control'],'no-store');assert.equal(finishes.length,1);assert.deepEqual(finishes[0].p_suggestions,suggestions);
    assert.ok(calls.findIndex(u=>u.includes('reserve_ai'))<calls.findIndex(u=>u.includes('api.openai.com')));
    assert.equal(finishes[0].p_model,'gpt-6-luna');
    for(const kind of ['provider','timeout','bad','partial','duplicates','branding']){mode=kind;finishes=[];calls=[];const r=await invoke();assert.equal(r.code,503);assert.doesNotMatch(r.body.error,/private|secret/);assert.equal(finishes.length,1);assert.equal(finishes[0].p_suggestions,null);
      assert.equal(finishes[0].p_model,'gpt-6-luna');
      assert.equal(calls.filter(u=>u.includes('/rpc/reserve_ai')).length,1);
      assert.equal(calls.filter(u=>u.includes('api.openai.com')).length,1);
    }
    process.env.VERCEL_ENV='preview';delete process.env.NOTAI_PREVIEW_WRITES;calls=[];
    assert.equal((await invoke('GET')).body.available,false);assert.equal((await invoke()).code,503);assert.ok(!calls.some(u=>u.includes('reserve_ai')));
  }finally{globalThis.fetch=originalFetch;for(const n of names)if(old[n]===undefined)delete process.env[n];else process.env[n]=old[n];}
});

test('release checks reject unrelated sets and an off-topic third suggestion',async()=>{
  const {onTopic,examples}=await import('../scripts/check-wording.mjs');
  const sample=[suggestions[0],suggestions[1],{line1:'Dad is my title',line2:'Coach is my game'}];
  assert.equal(onTopic(examples[0],sample),true);
  assert.equal(onTopic(examples[1],sample),false);
  assert.equal(onTopic(examples[0],[...sample.slice(0,2),{line1:'Mountain walks',line2:'All weekend'}]),false);
  assert.equal(onTopic(examples[1],[{line1:'Santa',line2:'loves my cookies'},{line1:'Baking',line2:'for family'},{line1:'Merry Christmas',line2:'from my oven'}]),true);
});
