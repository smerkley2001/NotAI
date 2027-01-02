import {db} from '../lib/server.js';
import {publicPreview,publicCatalog} from '../lib/landing-occasion.js';
import {sitemapXml} from '../lib/search.js';
import {templates} from '../src/collections.js';

async function collections(){
  if(publicPreview()){
    const {occasions}=await publicCatalog();
    // Summaries omit archived overrides and may hide a custom symbol.
    const missing=templates.filter(t=>!occasions.some(o=>o.slug===t.slug));
    const overrides=await Promise.all(missing.map(t=>publicCatalog(t.slug)));
    return [...occasions.map(o=>({slug:o.slug,status:o.status,starter:true})),
      ...overrides.filter(Boolean).map(({occasion:o})=>({slug:o.slug,status:o.status,starter:o.starters?.[0]}))];
  }
  // Match the landing page's publication and nonempty starter checks.
  const {data,error}=await db().from('occasions').select('slug,status,starter:starters->0')
    .in('status',['published','archived']);
  if(error)throw error;
  return data;
}

export default async function handler(req,res){
  if(!['GET','HEAD'].includes(req.method)){
    res.setHeader('Allow','GET, HEAD');
    return res.status(405).end();
  }
  try{
    const xml=sitemapXml(await collections());
    res.setHeader('Content-Type','application/xml; charset=utf-8');
    res.setHeader('Cache-Control','public, max-age=0, s-maxage=300');
    return res.status(200).end(req.method==='HEAD'?undefined:xml);
  }catch{
    // Ask crawlers to retry rather than advertise an incomplete catalog.
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Retry-After','300');
    return res.status(503).end();
  }
}
