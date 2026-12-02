import {createHmac,timingSafeEqual} from 'node:crypto';
import {issue} from './printful.js';
import {checked,refreshPrintful} from './printful-orders.js';
import {canonicalOrigin} from './server.js';

const events=['package_shipped','order_updated','order_failed','order_canceled','order_remove_hold'];
export function sameSecret(actual,expected){
  if(typeof actual!=='string'||typeof expected!=='string'||!expected)return false;
  const a=Buffer.from(actual),b=Buffer.from(expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}
export function hookKey(secret){
  if(!secret||secret.length<24)throw issue('Tracking authorization has not been configured.',503);
  return createHmac('sha256',secret).update('notai-printful-shipping-v1').digest('hex');
}
export async function ensureTrackingHook(provider,secret){
  const url=new URL('/api/printful-tracking',canonicalOrigin);
  url.searchParams.set('hook',hookKey(secret));
  const previous=await provider.call('GET','/webhooks',undefined,{allowMissing:true});
  if(previous?.url){
    const current=new URL(previous.url);
    if(current.origin!==url.origin||current.pathname!==url.pathname)return 'another_store_callback';
    if(previous.url===url.href&&events.every(e=>previous.types?.includes(e)))return 'connected';
  }
  await provider.call('POST','/webhooks',{url:url.href,types:[...new Set([...(previous?.types||[]),...events])],...(previous?.params?{params:previous.params}:{})});
  return 'connected';
}
export async function receiveTracking(store,provider,event,verifyPayment){
  if(String(event?.store)!==provider.storeId||!events.includes(event.type))return 'ignored';
  const providerId=event.data?.order?.id;
  if(!Number.isSafeInteger(providerId)||providerId<=0)return 'ignored';
  const row=await checked(store.from('printful_submissions').select('order_id').eq('provider_id',providerId).maybeSingle());
  if(!row)return 'ignored';
  // Treat the notification as a wake-up. Only the authenticated Orders API supplies tracking details.
  await refreshPrintful(store,provider,row.order_id,verifyPayment);
  return 'updated';
}
export async function catchUp(store,provider,verifyPayment){
  const monthAgo=new Date(Date.now()-45*86400000).toISOString();
  const rows=await checked(store.from('printful_submissions').select('order_id').not('provider_id','is',null)
    .or('provider_status.is.null,provider_status.not.in.(fulfilled,canceled,archived),submitted_at.gte.'+monthAgo)
    .order('checked_at',{ascending:true,nullsFirst:true}).limit(25));
  let failed=0;
  for(let i=0;i<rows.length;i+=4){
    await Promise.all(rows.slice(i,i+4).map(async row=>{
      try{await refreshPrintful(store,provider,row.order_id,verifyPayment);}
      catch{failed++;await store.from('printful_submissions').update({checked_at:new Date().toISOString()}).eq('order_id',row.order_id);}
    }));
  }
  return {checked:rows.length,failed};
}
