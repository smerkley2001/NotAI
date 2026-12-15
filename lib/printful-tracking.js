import {createHmac,timingSafeEqual} from 'node:crypto';
import {issue} from './printful.js';
import {checked,refreshPrintful} from './printful-orders.js';
import {canonicalOrigin} from './server.js';
import {recordFailureNotification} from './printful-errors.js';

const events=['package_shipped','package_returned','order_updated','order_failed','order_canceled','order_remove_hold'];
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
  if(event.type==='order_failed')await recordFailureNotification(store,row.order_id,event);
  // Treat the notification as a wake-up. Only the authenticated Orders API supplies tracking details.
  await refreshPrintful(store,provider,row.order_id,verifyPayment,{checkDelivery:event.type!=='package_returned'});
  if(event.type==='package_returned'){
    const shipment=event.data?.shipment?.id;
    if(!Number.isSafeInteger(shipment)||shipment<=0)return 'ignored';
    // The authenticated sync records only shipments belonging to this Printful order.
    const when=Number.isSafeInteger(event.created)&&event.created>0&&event.created<=Math.floor(Date.now()/1000)?new Date(event.created*1000):new Date();
    const recorded=await checked(store.rpc('mark_printful_return',{p_order:row.order_id,p_package:'printful:'+providerId+':'+shipment,p_at:when.toISOString(),p_reason:String(event.data.reason||'').slice(0,500)}));
    if(!recorded)throw issue('The returned package is not available from Printful yet.',503);
  }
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
      try{const status=await refreshPrintful(store,provider,row.order_id,verifyPayment);if(status?.delivery_pending)failed++;}
      catch{failed++;await store.from('printful_submissions').update({checked_at:new Date().toISOString()}).eq('order_id',row.order_id);}
    }));
  }
  return {checked:rows.length,failed};
}
