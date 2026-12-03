import assert from 'node:assert/strict';
import test from 'node:test';
import handler,{occasionValues} from '../api/occasions.js';

const ownerId='10000000-0000-4000-8000-000000000001';
const sample={name:'Christmas',slug:'christmas',description:'December 25',status:'published',featured:true,
  colors:['#EE2200'],garment_colors:['black'],symbols:[{key:'tree',label:'Tree',image:null}],
  starters:[{name:'Home',line1:'home for Christmas',line2:'with my people',icon_key:'tree',accent_color:'#ee2200'}]};
function invoke(query,method='GET',body,authorized=false){
  const req={query,method,body,headers:authorized?{authorization:'Bearer test'}:{}};
  const res={setHeader(){},status(n){this.code=n;return this;},json(value){this.body=value;return this;}};
  return handler(req,res).then(()=>res);
}
test('publication checks printable text, dates, palette and matching symbols',()=>{
  assert.equal(occasionValues(sample).starters[0].accent_color,'#EE2200');
  assert.throws(()=>occasionValues({...sample,featured_from:'2026-12-26',featured_to:'2026-12-01'}),/end date/);
  assert.throws(()=>occasionValues({...sample,colors:['#993311']}),/accent|palette/);
  assert.throws(()=>occasionValues({...sample,symbols:[{key:'new-png',label:'Art',image:'data:image/png;base64,invalid'}]}),/PNG/);
  assert.throws(()=>occasionValues({...sample,starters:[{...sample.starters[0],line1:'💫'}]}),/cannot be printed/);
});
test('public browsing hides drafts and writes enforce owner membership and optimistic concurrency',async()=>{
  const prior=globalThis.fetch,old=process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls=[];let isOwner=false;process.env.SUPABASE_SERVICE_ROLE_KEY='test-only';
  try{
    globalThis.fetch=async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:input);calls.push({url,method:init?.method||'GET'});
      let data=url.pathname.endsWith('/user')?{id:ownerId,is_anonymous:false}:url.pathname.endsWith('/shop_owners')?(isOwner?{auth_user_id:ownerId}:null):[];
      if(url.searchParams.get('select')?.includes('preview:starters->0'))data=[
        {slug:'christmas',preview:sample.starters[0]},
        {slug:'custom',preview:{...sample.starters[0],icon_key:'custom-art'}}
      ];
      return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
    };
    assert.equal((await invoke({manage:'1'})).code,401);
    assert.equal((await invoke({},'POST',sample,true)).code,403);
    assert.equal(calls.some(c=>c.url.pathname.endsWith('/occasions')),false);
    const listing=await invoke({});
    assert.equal(listing.code,200);assert.equal(calls.at(-1).url.searchParams.get('status'),'eq.published');
    assert.deepEqual(listing.body.occasions.map(o=>o.starters),[[sample.starters[0]],[]]);
    assert.equal(calls.at(-1).url.searchParams.get('select').includes('symbols'),false);
    assert.equal((await invoke({slug:'christmas'})).code,404);assert.equal(calls.at(-1).url.searchParams.get('status'),'in.(published,archived)');
    assert.equal(calls.at(-1).url.searchParams.get('select').includes('symbols'),true);
    isOwner=true;
    assert.equal((await invoke({},'POST',{...sample,id:ownerId,version:3},true)).code,409);
    assert.equal(calls.at(-1).method,'PATCH');assert.equal(calls.at(-1).url.searchParams.get('version'),'eq.3');
  }finally{globalThis.fetch=prior;if(old===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=old;}
});

