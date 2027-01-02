import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {collectionHtml} from '../lib/collection-page.js';
import {searchMetadata,sitemapXml} from '../lib/search.js';
import {templates} from '../src/collections.js';
import sitemap from '../api/sitemap.js';

const origin='https://www.notaijusti.com';
const urls=xml=>Array.from(xml.matchAll(/<loc>(.*?)<\/loc>/g),m=>m[1]);

test('only public storefront pages receive canonicals and enter the sitemap',async()=>{
  const pages=['index','occasions','sizes','help','stories','try'];
  const listed=urls(sitemapXml([]));
  const files=(await readdir('.')).filter(f=>f.endsWith('.html')&&!['Index.html','index-3.html'].includes(f));
  for(const file of files){
    const source=await readFile(file,'utf8');
    const html=source.replace('</title>','</title>'+searchMetadata(file,source));
    const head=html.split('</head>')[0];
    const url=origin+'/'+(file==='index.html'?'':file);
    if(pages.includes(file.slice(0,-5))){
      assert.ok(head.includes('rel="canonical" href="'+url+'"'),file);
      assert.match(head,/<meta name="description" content="[^"]+">/);
      assert.doesNotMatch(head,/noindex/);
      assert.ok(listed.includes(url));
    }else{
      assert.match(head,/<meta name="robots" content="noindex(?:,nofollow)?">/,file);
      assert.equal(head.match(/name="robots"/g).length,1);
      assert.ok(!listed.includes(url));
    }
  }
  assert.equal(listed.length,pages.length+templates.length);
  assert.match(await readFile('index.html','utf8'),/<meta name="google-site-verification" content="[\w-]+"/);
  assert.match(searchMetadata('future-account.html',''),/noindex/);
});

test('personalized query links use the same all-path matcher as the storefront security headers',async()=>{
  const {headers}=JSON.parse(await readFile('vercel.json','utf8'));
  const allPaths=headers.find(rule=>rule.headers.some(h=>h.key==='X-Frame-Options')).source;
  assert.equal(allPaths,'/(.*)');
  for(const key of ['design','draft','revision','gift','token']){
    const rule=headers.find(rule=>rule.has?.length===1&&rule.has[0].type==='query'&&rule.has[0].key===key);
    assert.equal(rule?.source,allPaths,key);
    assert.ok(rule.headers.some(h=>h.key==='X-Robots-Tag'&&h.value==='noindex'),key);
  }
});

test('collections use their final public URLs and archived or invalid entries stay out',()=>{
  const row=(slug,status='published',starter={})=>({slug,status,starter});
  const xml=sitemapXml([row('soccer'),row('dog-lovers','archived'),row('teachers','draft'),
    row('christmas'),row('winter-fun'),row('summer','draft'),row('autumn','archived'),
    row('no-starters','published',null),row('../bad?token=x&y')]);
  const listed=urls(xml);
  assert.deepEqual(listed.slice(6),['/christmas','/grandparents','/soccer','/teachers','/c/winter-fun'].map(path=>origin+path));
  assert.equal(new Set(listed).size,listed.length);
  for(const slug of ['soccer','winter-fun']){
    const html=collectionHtml({...templates[0],slug});
    const url=listed.find(u=>u.endsWith('/'+slug));
    assert.ok(html.includes('rel="canonical" href="'+url+'"'));
    assert.ok(html.includes('property="og:url" content="'+url+'"'));
  }
});

test('the sitemap serves XML without private data and asks for a retry on an outage',async t=>{
  const env=process.env;
  process.env={...env,VERCEL_ENV:'production',SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture'};
  t.after(()=>{process.env=env;});
  let failed=false;
  const requests=[];
  t.mock.method(globalThis,'fetch',async url=>{
    requests.push(new URL(url));
    if(failed)return Response.json({message:'private database error'},{status:400});
    return Response.json([{slug:'new-year',status:'published',starter:{name:'starter text'}}]);
  });
  async function run(method){
    const res={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},end(body){this.body=body;}};
    await sitemap({method},res);
    return res;
  }
  assert.equal((await run('POST')).code,405);
  assert.equal(requests.length,0);
  const response=await run('GET');
  assert.equal(response.code,200);
  assert.equal(requests[0].searchParams.get('status'),'in.(published,archived)');
  assert.match(response.headers['Content-Type'],/^application\/xml/);
  assert.ok(urls(response.body).includes(origin+'/c/new-year'));
  assert.doesNotMatch(response.body,/starter text/);
  assert.equal((await run('HEAD')).body,undefined);
  failed=true;
  const error=await run('GET');
  assert.equal(error.code,503);
  assert.equal(error.headers['Cache-Control'],'no-store');
  assert.equal(error.body,undefined);
});

test('a locked preview respects archived overrides and published custom symbols',async t=>{
  const env=process.env;
  process.env={...env,VERCEL_ENV:'preview',SUPABASE_SERVICE_ROLE_KEY:''};
  t.after(()=>{process.env=env;});
  t.mock.method(globalThis,'fetch',async url=>{
    const slug=new URL(url).searchParams.get('slug');
    if(!slug)return Response.json({occasions:[{slug:'class-club',status:'published',starters:[]}]});
    if(slug==='teachers')return Response.json({occasion:{slug,status:'archived'}});
    return new Response(null,{status:404});
  });
  const res={setHeader(){},status(code){this.code=code;return this;},end(body){this.body=body;}};
  await sitemap({method:'GET'},res);
  assert.equal(res.code,200);
  assert.ok(!urls(res.body).includes(origin+'/teachers'));
  assert.ok(urls(res.body).includes(origin+'/c/class-club'));
  assert.ok(urls(res.body).includes(origin+'/dog-lovers'));
});
