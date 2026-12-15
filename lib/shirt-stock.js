import {garmentId,garmentFor} from '../src/garments.js';
import {placements,printfulClient} from './printful.js';

export const stockFields='id,color_key,size_key,fulfillment_provider,provider_variant_id,provider_product_id';
const normalize=value=>String(value??'').trim().toLowerCase().replaceAll('-',' ');
const unavailable=new Set(['out_of_stock','supplier_out_of_stock','temporary_out_of_stock','discontinued','not_available']);
const message='We could not confirm stock with Printful. Your design is saved. Please try again in a moment.';

// Preview lookups share short-lived supplier reads. Both checkout and payment
// recovery use checkStock directly and always get a fresh supplier response.
const recent=new Map();
export function reviewStock(variants,selected,provider=printfulClient(),cache=recent){
  const cached={call(method,path){
    const now=Date.now();
    for(const [k,v] of cache)if(v.until<=now)cache.delete(k);
    if(cache.has(path))return cache.get(path).value;
    const entry={until:now+45000};
    entry.value=provider.call(method,path).catch(error=>{
      if(cache.get(path)===entry)cache.delete(path);
      throw error;
    });
    if(cache.size<256)cache.set(path,entry);
    return entry.value;
  }};
  return checkStock(variants,cached,{selected:selected||null});
}

export async function checkStock(variants,provider=printfulClient(),{selected}={}){
  const catalogs=new Map();
  await Promise.all([...new Set(variants.map(garmentId))].map(async productId=>{
    if(!garmentFor(productId))return;
    try{
      const [catalog,areas]=await Promise.all([
        provider.call('GET','/products/'+productId),
        provider.call('GET','/mockup-generator/printfiles/'+productId+'?technique=DTG')
      ]);
      if(catalog?.product?.id!==productId||areas?.product_id!==productId||!Array.isArray(catalog.variants))throw Error('Incomplete catalog');
      catalogs.set(productId,{catalog,areas});
    }catch{}
  }));
  const results={};let cursor=0;
  async function check(row){
    if(!garmentFor(garmentId(row)))return [row.id,'unsupported'];
    const source=catalogs.get(garmentId(row));
    if(!source)return [row.id,'unknown'];
    const {catalog,areas}=source;
    const id=Number(row.provider_variant_id);
    const blank=catalog.variants.find(v=>v.id===id);
    if(row.fulfillment_provider!=='Printful'||!blank||normalize(blank.color)!==normalize(row.color_key)||normalize(blank.size)!==normalize(row.size_key)){
      return [row.id,'unsupported'];
    }
    if(catalog.product.is_discontinued)return [row.id,'unsupported'];
    try{placements(areas,id);}catch{return [row.id,'unsupported'];}
    const us=blank.availability_status?.find(r=>r.region==='US')?.status;
    if(unavailable.has(us)||blank.in_stock===false)return [row.id,'unavailable'];
    if(us!=='in_stock')return [row.id,'unknown'];
    // The US catalog can rule out sizes. Only a regional DTG check can
    // confirm them. Leave alternate sizes explicitly subject to checkout.
    if(selected!==undefined&&row.id!==selected)return [row.id,'unchecked'];
    try{
      const stock=await provider.call('GET','/v2/catalog-variants/'+id+'/availability?techniques=dtg&selling_region_name=north_america');
      const regions=stock?.techniques?.find(t=>t.technique==='dtg')?.selling_regions;
      const regional=regions?.find(r=>['north_america','usa','us'].includes(normalize(r.name).replaceAll(' ','_')));
      const status=normalize(regional?.availability).replaceAll(' ','_');
      if(stock?.catalog_variant_id!==id)return [row.id,'unknown'];
      return [row.id,status==='in_stock'?'available':unavailable.has(status)?'unavailable':'unknown'];
    }catch{return [row.id,'unknown'];}
  }
  // Bound concurrent supplier requests; catalog growth must not create a request burst.
  await Promise.all(Array.from({length:Math.min(4,variants.length)},async()=>{
    while(cursor<variants.length){const [id,state]=await check(variants[cursor++]);results[id]=state;}
  }));
  return results;
}

export async function requireStock(row,{gift=false,read=checkStock}={}){
  let state;
  try{state=(await read([row]))[row.id];}catch{state='unknown';}
  if(state==='available')return;
  const shirt=row.color_key+' shirt in size '+row.size_key;
  if(state==='unavailable'||state==='unsupported'){
    const reason=state==='unavailable'?' is currently out of stock for U.S. orders.':' is unavailable with this front and back print.';
    const next=gift?'Your gift selection is saved. Check back later or ask the recipient to choose another size in a new invitation.':'Your design is saved. Choose another available size or check back later.';
    throw Object.assign(new Error('The '+shirt+reason+' '+next),{status:422,stockState:state});
  }
  throw Object.assign(new Error(message),{status:503,stockState:'unknown'});
}
