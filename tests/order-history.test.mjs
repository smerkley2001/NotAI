import test from 'node:test';
import assert from 'node:assert/strict';
import orderArtwork from '../api/order-artwork.js';

const id='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
async function request(ids,headers={authorization:'Bearer test'}){
  const res={setHeader(k,v){this[k]=v;},status(code){this.code=code;return this;},json(data){this.body=data;}};
  await orderArtwork({method:'GET',headers,query:{ids}},res);
  assert.equal(res['Cache-Control'],'no-store');
  return res;
}
test('history returns only renderer versions for requested orders of the active profile',async t=>{
  process.env.SUPABASE_URL='https://mock.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY='mock-service';
  process.env.SUPABASE_PUBLISHABLE_KEY='mock-public';
  let archived=false;
  const queries=[];
  t.mock.method(globalThis,'fetch',async input=>{
    const url=new URL(input.url||input);
    const params=Object.fromEntries(url.searchParams);
    queries.push([url.pathname,params]);
    if(url.pathname==='/auth/v1/user')return Response.json({id:'member',is_anonymous:false});
    if(url.pathname==='/rest/v1/profiles')return Response.json(archived?[]:[{id:'buyer'}]);
    if(url.pathname==='/rest/v1/orders')return Response.json([{id,order_print_jobs:{renderer_version:'notai-print-v3',lease:'private'}}]);
    return Response.json({},{status:400});
  });
  assert.equal((await request(id,{})).code,401);
  for(const bad of ['',id+',invalid',[id],Array(25).fill(id).join(',')])assert.equal((await request(bad)).code,400);
  assert.ok(queries.every(([path])=>path==='/auth/v1/user'));
  const result=await request(id+','+other);
  assert.equal(result.code,200);
  assert.deepEqual(result.body,{versions:{[id]:'notai-print-v3'}});
  assert.deepEqual(queries.slice(-2),[
    ['/rest/v1/profiles',{select:'id',auth_user_id:'eq.member',archived_at:'is.null'}],
    ['/rest/v1/orders',{select:'id,order_print_jobs(renderer_version)',user_id:'eq.buyer',id:'in.('+id+','+other+')'}]
  ]);
  archived=true;
  assert.deepEqual((await request(id)).body,{versions:{}});
  assert.equal(queries.at(-1)[0],'/rest/v1/profiles');
});
