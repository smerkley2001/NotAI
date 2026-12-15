import {createHash} from 'node:crypto';
import {validUuid} from './server.js';

const pending='buyer_review_requested',answered='buyer_review_answered';
const issue=(message,status=400)=>Object.assign(new Error(message),{status});
async function rows(query){
  const {data,error}=await query;
  if(error)throw issue('Order help is temporarily unavailable. Please try again.',503);
  return data;
}
function note(value){
  if(typeof value!=='string'||!value.trim()||value.length>600)throw issue('Please enter a short message of up to 600 characters.');
  return value.trim();
}
function publicRequest(row){
  const {reason,message,reply,answered_at}=row.details;
  return {id:row.id,created_at:row.created_at,reason,message,reply,answered_at};
}
export async function buyerHelp(store,account,orderId,body){
  if(!validUuid(orderId))throw issue('Choose an order from My orders.');
  const missing=()=>issue('We couldn’t find that order in your account.',404);
  const profile=await rows(store.from('profiles').select('id').eq('auth_user_id',account).is('archived_at',null).maybeSingle());
  if(!profile)throw missing();
  const order=await rows(store.from('orders').select('payment_status,fulfillment_status,printful_submissions(submitted_at,approved_at)')
    .eq('id',orderId).eq('user_id',profile.id).maybeSingle());
  if(!order||!['paid','partially_refunded','refunded'].includes(order.payment_status))throw missing();
  const cancel=order.fulfillment_status==='unfulfilled'&&order.payment_status!=='refunded'&&
    !order.printful_submissions?.submitted_at&&!order.printful_submissions?.approved_at;
  const read=()=>rows(store.from('order_events').select('id,created_at,event_type,details')
    .eq('order_id',orderId).eq('actor_id',profile.id).in('event_type',[pending,answered])
    .order('created_at',{ascending:false}).limit(10));
  let history=await read();
  if(body){
    const message=note(body.message),reason=body.reason,last=history[0];
    if(!['cancel','damaged','defective','incorrect','delivery'].includes(reason))throw issue('Choose the reason for your request.');
    if(last?.event_type===pending){
      if(last.details.reason!==reason||last.details.message!==message)throw issue('A request is already open. Refresh the order to see it.',409);
    }else{
      if((body.previous||null)!==(last?.id||null))throw issue('There’s an update on this order. Refresh to see it.',409);
      if(!cancel&&reason==='cancel')throw issue('This order can no longer be cancelled here. Refresh to check its status.',409);
      if(['damaged','defective','incorrect'].includes(reason)&&!['shipped','partially_shipped','delivered','returned'].includes(order.fulfillment_status))
        throw issue('You can report an item problem once your order ships.',409);
      // Concurrent submissions for one order share a slot until the owner replies.
      const id=createHash('sha256').update('buyer-review/'+orderId.toLowerCase()+'/'+(last?.id||'first')).digest('hex').slice(0,32);
      const created=await store.from('order_events').insert({id,order_id:orderId,actor_id:profile.id,event_type:pending,details:{reason,message}});
      if(created.error&&created.error.code!=='23505')throw issue('We couldn’t save your request. Please try again.',503);
      history=await read();
      if(history[0]?.details.message!==message||history[0]?.details.reason!==reason)throw issue('Refresh the order to see the latest request.',409);
    }
  }
  return {cancel,requests:history.map(publicRequest)};
}

export async function openRequests(store){
  const records=await rows(store.from('order_events').select('id,created_at,order_id,details,orders(order_number)')
    .eq('event_type',pending).order('created_at').limit(50));
  return records.map(row=>({...publicRequest(row),order_id:row.order_id,order_number:row.orders.order_number}));
}
export async function answerRequest(store,owner,body){
  if(!validUuid(body.request_id))throw issue('Choose an open request.');
  const reply=note(body.reply);
  const target=()=>store.from('order_events');
  const filter=q=>q.eq('order_id',body.order_id).eq('id',body.request_id).eq('event_type',pending);
  const row=await rows(filter(target().select('details')).maybeSingle());
  if(row){
    const details={...row.details,reply,answered_by:owner,answered_at:new Date().toISOString()};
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
