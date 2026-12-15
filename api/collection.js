import {db,noStore,respondError} from '../lib/server.js';
import {templates} from '../src/collections.js';
import {collectionHtml} from '../lib/collection-page.js';

export default async function handler(req,res){
 noStore(res);
 if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');return res.status(405).end();}
 const slug=req.query?.slug;
 const unavailable=()=>res.status(404).send('<!doctype html><title>Collection unavailable</title><p>This collection is unavailable. <a href="/">Start your own design</a></p>');
 if(typeof slug!=='string'||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return unavailable();
 try{
   const {data,error}=await db().from('occasions')
    .select('id,slug,name,description,status,order_from,order_to,colors,symbols,starters,garment_colors,version')
    .eq('slug',slug).in('status',['published','archived']).maybeSingle();
   if(error)throw error;
   const page=data||templates.find(t=>t.slug===slug);
   if(data&&data.status!=='published'||!page?.starters.length)return unavailable();
   res.setHeader('Content-Type','text/html; charset=utf-8');
   res.setHeader('Referrer-Policy','no-referrer');
   return res.status(200).send(collectionHtml(page));
 }catch(error){return respondError(res,error);}
}
