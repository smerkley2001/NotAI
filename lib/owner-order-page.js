import {dateValid} from './finance.js';
import {validUuid} from './server.js';
import {pageSize,defaults,orderNumber,openStages,paymentChoices,productionChoices} from '../src/order-filters.js';

const invalid=message=>Object.assign(new Error(message),{status:400});
const zone=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',timeZoneName:'shortOffset'});
// US Central changes offset after local midnight. Evaluate each boundary separately.
function midnight(day,addDays=0){
  const utc=new Date(day+'T00:00:00Z');
  utc.setUTCDate(utc.getUTCDate()+addDays);
  const offset=zone.formatToParts(utc).find(p=>p.type==='timeZoneName').value;
  return new Date(+utc-Number(offset.slice(3))*3600000).toISOString();
}
export function orderFilters(q={},desk=false){
  const f=defaults(desk);
  if(q.number!==undefined&&q.number!==''){
    f.number=orderNumber(q.number);
    if(!f.number)throw invalid('Enter a valid order number.');
  }
  f.occasion=q.occasion||'';
  if(f.occasion&&!validUuid(f.occasion))throw invalid('Choose a valid occasion.');
  for(const k of ['payment','production','from','to'])if(q[k]!==undefined)f[k]=q[k];
  if(!Object.hasOwn(paymentChoices,f.payment)||typeof f.payment!=='string'||
     !Object.hasOwn(productionChoices,f.production)||typeof f.production!=='string')throw invalid('Choose a valid payment and production status.');
  if((f.from!==''&&!dateValid(f.from))||(f.to!==''&&!dateValid(f.to))||(f.from&&f.to&&f.from>f.to))throw invalid('Enter a valid order date range. The end date must be on or after the start date.');
  if(q.page!==undefined&&(!/^[1-9]\d{0,7}$/.test(q.page)||Array.isArray(q.page)))throw invalid('Choose a valid page number.');
  if(q.focus&&!validUuid(q.focus))throw invalid('Invalid order link.');
  return {...f,page:Number(q.page||1),start:f.from&&midnight(f.from),end:f.to&&midnight(f.to,1)};
}
export async function ownerOrderPage(store,params,fields,desk=false,retry=true){
  const f=orderFilters(params,desk);
  function filtered(query){
    // The exact lookup spans the authorized queue, including closed orders.
    if(f.number)return query.eq('order_number',f.number);
    if(f.occasion)query=query.eq('occasion_id',f.occasion);
    if(f.start)query=query.gte('created_at',f.start);
    if(f.end)query=query.lt('created_at',f.end);
    if(f.payment==='sales')query=query.in('payment_status',['paid','partially_refunded']);
    else if(f.payment!=='all')query=query.eq('payment_status',f.payment);
    if(f.production==='open')query=query.in('fulfillment_status',openStages);
    else if(f.production==='produced')query=query.in('fulfillment_status',['shipped','delivered']);
    else if(f.production!=='all')query=query.eq('fulfillment_status',f.production);
    return query;
  }
  const countQuery=()=>filtered(store.from('orders').select('id',{head:true,count:'exact'}));
  const total=await countQuery();
  if(total.error)throw total.error;
  let target=f.page,focusMissing=false;
  if(params.focus&&!f.number){
    const item=await filtered(store.from('orders').select('order_number')).eq('id',params.focus).maybeSingle();
    if(item.error)throw item.error;
    if(item.data){
      const before=await countQuery()[desk?'lt':'gt']('order_number',item.data.order_number);
      if(before.error)throw before.error;
      target=1+Math.floor(before.count/pageSize);
    }else focusMissing=true;
  }
  const pages=Math.max(1,Math.ceil(total.count/pageSize)),page=Math.min(target,pages);
  const start=(page-1)*pageSize;
  let orders=[];
  if(total.count){
    const result=await filtered(store.from('orders').select(fields+',payment_events(event_type,processing_status,processed_at)')).order('order_number',{ascending:desk})
      .order('id',{referencedTable:'order_items'}).range(start,start+pageSize-1);
    if(retry&&page>1&&(result.error?.code==='PGRST103'||result.data?.length===0)){
      return ownerOrderPage(store,params,fields,desk,false);
    }
    if(result.error)throw result.error;
    orders=result.data;
    for(const order of orders){
      // Webhook retries must not restart the age. Keep event records server-side.
      let paidAt=null;
      for(const event of order.payment_events||[]){
        if(event.event_type!=='paid'||event.processing_status!=='processed'||!Number.isFinite(Date.parse(event.processed_at)))continue;
        if(!paidAt||Date.parse(event.processed_at)<Date.parse(paidAt))paidAt=event.processed_at;
      }
      delete order.payment_events;
      if(paidAt)order.paid_at=paidAt;
    }
  }
  return {orders,pagination:{total:total.count,page,pages,page_size:pageSize},focus_missing:focusMissing};
}
