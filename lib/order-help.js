import {customerText} from '../src/customer-text.js';
import {pageInfo,pageNumber,pageSize} from '../src/owner-list-state.js';
import {createHash} from 'node:crypto';
import {validUuid} from './server.js';

const pending='buyer_review_requested',answered='buyer_review_answered';
const issue=(message,status=400)=>Object.assign(new Error(message),{status});
async function rows(query){
  const {data,error}=await query;
  if(error)throw issue('Order help is temporarily unavailable. Please try again.',503);
  return data;
}
const note=value=>customerText('help',value);
function publicRequest(row){
  const {reason,message,reply,answered_at,decision}=row.details;
  return {id:row.id,created_at:row.created_at,reason,message,reply,answered_at,decision};
}
export async function buyerHelp(store,account,orderId,body){
  const message=body!=null?note(body.message):null;
  if(body!=null&&!['cancel','damaged','defective','incorrect','delivery'].includes(body.reason))throw issue('Choose the reason for your request.');
  if(body?.previous!=null&&!validUuid(body.previous))throw issue('Refresh this order before sending a new request.');
  if(!validUuid(orderId))throw issue('Choose an order from My orders.');
  const missing=()=>issue('We couldn’t find that order in your account.',404);
  const profile=await rows(store.from('profiles').select('id').eq('auth_user_id',account).is('archived_at',null).maybeSingle());
  if(!profile)throw missing();
  const order=await rows(store.from('orders').select('payment_status,fulfillment_status,printful_submissions(submitted_at,approved_at)')
    .eq('id',orderId).eq('user_id',profile.id).maybeSingle());
  if(!order||!['paid','partially_refunded','refunded'].includes(order.payment_status))throw missing();
  const cancel=order.fulfillment_status==='unfulfilled'&&order.payment_status!=='refunded'&&
    !order.printful_submissions?.submitted_at&&!order.printful_submissions?.approved_at;
  const byOrder=()=>store.from('order_events').select('id,created_at,event_type,details')
    .eq('order_id',orderId).eq('actor_id',profile.id).order('created_at',{ascending:false}).order('id',{ascending:false});
  async function read(){
    // The newest request is the retry cursor, even when an older open
    // cancellation needs to stay at the top of the screen.
    const [waiting,recent]=await Promise.all([
      rows(byOrder().eq('event_type',pending).limit(2)),
      rows(byOrder().in('event_type',[pending,answered]).limit(12))
    ]);
    return {previous:recent[0]?.id||null,items:[...waiting,...recent.filter(row=>row.event_type===answered).slice(0,10)]};
  }
  let history=await read();
  if(body){
    const reason=body.reason;
    const isCancel=reason==='cancel';
    const existing=history.items.find(v=>v.event_type===pending&&(v.details.reason==='cancel')===isCancel);
    if(existing){
      if(existing.details.reason!==reason||existing.details.message!==message)throw issue('A request of this kind is already open. Refresh the order to see it.',409);
    }else{
      const {previous}=history;
      if((body.previous||null)!==previous)throw issue('There’s an update on this order. Refresh to see it.',409);
      if(!cancel&&isCancel)throw issue('This order can no longer be cancelled here. Refresh to check its status.',409);
      if(['damaged','defective','incorrect'].includes(reason)&&!['shipped','partially_shipped','delivered','returned'].includes(order.fulfillment_status))
        throw issue('You can report an item problem once your order ships.',409);
      const slot=isCancel?'cancellation':'question';
      const id=createHash('sha256').update('buyer-review/'+orderId.toLowerCase()+'/'+slot+'/'+(previous||'first')).digest('hex').slice(0,32);
      const created=await store.from('order_events').insert({id,order_id:orderId,actor_id:profile.id,event_type:pending,details:{reason,message}});
      if(created.error?.code==='P0001')throw issue('The order changed. Refresh it before requesting a review.',409);
      if(created.error&&created.error.code!=='23505')throw issue('We couldn’t save your request. Please try again.',503);
      history=await read();
      if(!history.items.some(v=>v.event_type===pending&&v.details.message===message&&v.details.reason===reason))
        throw issue('Refresh the order to see the latest request.',409);
    }
  }
  return {cancel,previous:history.previous,requests:history.items.map(publicRequest)};
}

export async function openRequests(store,requested=1){
  let page=pageNumber(requested);
  for(let attempt=0;attempt<2;attempt++){
    const start=(page-1)*pageSize;
    const {data,count,error}=await store.from('order_events')
      .select('id,created_at,order_id,details,orders(order_number,fulfillment_status)',{count:'exact'})
      .eq('event_type',pending).order('created_at').order('id').range(start,start+pageSize-1);
    if(error&&error.code!=='PGRST103')throw issue('Could not load customer requests.',503);
    const requestPage=pageInfo(count??data?.length??0,page);
    if(requestPage.page!==page&&!attempt){page=requestPage.page;continue;}
    const requests=(data||[]).map(row=>({...publicRequest(row),order_id:row.order_id,
      order_number:row.orders.order_number,cancelled:row.orders.fulfillment_status==='cancelled'}));
    return {requests,requestPage};
  }
}
export async function answerRequest(store,owner,body){
  if(!validUuid(body.request_id))throw issue('Choose an open request.');
  const reply=note(body.reply);
  const target=()=>store.from('order_events');
  const filter=q=>q.eq('order_id',body.order_id).eq('id',body.request_id).eq('event_type',pending);
  const row=await rows(filter(target().select('details')).maybeSingle());
  if(row){
    const details={...row.details,reply,answered_by:owner,answered_at:new Date().toISOString()};
    if(row.details.reason==='cancel'){
      if(!['declined','cancelled'].includes(body.decision))throw issue('Choose how the cancellation was resolved.');
      const order=await rows(store.from('orders').select('fulfillment_status').eq('id',body.order_id).maybeSingle());
      if(!order||(order.fulfillment_status==='cancelled')!==(body.decision==='cancelled'))throw issue('Check the current order status before closing the cancellation request.',409);
      details.decision=body.decision;
    }
    const updated=await rows(filter(target().update({event_type:answered,details})).select('id').maybeSingle());
    if(updated)return {answered:true};
  }
  throw issue('This request was already answered or is no longer available. Refresh the desk.',409);
}
export async function checkCancellationRequests(store,orderId){
  const pendingCancellation=await rows(store.from('order_events').select('id').eq('order_id',orderId)
    .eq('event_type',pending).eq('details->>reason','cancel').limit(1));
  if(pendingCancellation.length)throw issue('Review the buyer’s cancellation request in Fulfillment before approving production.',409);
}
