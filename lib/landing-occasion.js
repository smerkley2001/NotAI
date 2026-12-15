import {db} from './server.js';
import {ready,readiness,settings} from './shop.js';
import {garments} from '../src/garments.js';

// A locked Vercel preview has no private database credentials. Read only the
// same public catalog a shopper can see. Never forward a request or its headers.
export const publicPreview=()=>process.env.VERCEL_ENV==='preview'&&!process.env.SUPABASE_SERVICE_ROLE_KEY;
export async function publicCatalog(slug){
  if(!publicPreview())throw new Error('The preview catalog is disabled.');
  const url=new URL('https://www.notaijusti.com/api/occasions');
  if(slug!==undefined){
    if(typeof slug!=='string'||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Object.assign(Error('Invalid occasion link.'),{status:400});
    url.searchParams.set('slug',slug);
  }
  const result=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(4500)});
  if(slug!==undefined&&result.status===404)return null;
  if(!result.ok)throw Object.assign(Error('The collection is temporarily unavailable.'),{status:503});
  const data=await result.json();
  if(slug!==undefined){
    const row=data?.occasion;
    if(row?.slug!==slug||!['published','archived'].includes(row.status))return null;
    return {occasion:row};
  }
  return {occasions:data.occasions.filter(o=>o.status==='published')};
}
export async function landingOccasion(slug){
  if(publicPreview())return (await publicCatalog(slug))?.occasion;
  const {data,error}=await db().from('occasions')
    .select('id,slug,name,description,status,order_from,order_to,colors,symbols,starters,garment_colors,version')
    .eq('slug',slug).in('status',['published','archived']).maybeSingle();
  if(error)throw error;
  return data;
}

// Price only the published colors a shopper can select. A pricing outage
// must never take the design page down or advertise a stale offer.
export async function landingOffer(page){
  const state=readiness();
  if(!ready(state)||state.owner_pilot)return null;
  try{
    const store=db();
    const [shop,quote]=await Promise.all([
      settings(store),
      store.from('product_variants').select('price_minor').eq('active',true).eq('currency','USD')
        .in('provider_product_id',garments.map(g=>g.id)).in('color_key',page.garment_colors)
        .order('price_minor').limit(1).maybeSingle()
    ]);
    if(!shop.ordering_open||quote.error||!quote.data)return null;
    return {price:quote.data.price_minor,shipping:shop.shipping_minor};
  }catch{return null;}
}
