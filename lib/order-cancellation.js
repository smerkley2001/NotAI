import {paymentClearOfDisputes} from './disputes.js';
import {randomUUID} from 'node:crypto';
import {externalId,verifyIdentity,issue} from './printful.js';

const options={timeout:20000,maxNetworkRetries:0};
async function checked(query){
  const {data,error}=await query;
  if(error)throw issue(error.message||'Cancellation could not be saved. Check its status before retrying.');
  return data;
}
async function orderData(store,id){
  const order=await checked(store.from('orders').select('*').eq('id',id).single());
  const cancellation=await checked(store.from('order_cancellations').select('*').eq('order_id',id).maybeSingle());
  return {order,cancellation};
}
export async function paymentRefunds(payments,order,{allowDisputed=false}={}){
  const payment=await payments.paymentIntents.retrieve(order.stripe_payment_intent,{expand:['latest_charge']},options);
  const charge=payment.latest_charge;
  if(payment.status!=='succeeded'||payment.currency!==order.currency.toLowerCase()||
     payment.amount_received!==order.total_minor||!charge||typeof charge!=='object'||!charge.paid||(!allowDisputed&&!await paymentClearOfDisputes(payments,charge)))
    throw issue('Verify the original payment in Stripe before refunding this order.');
  const refunds=[];
  let after;
  do{
    const page=await payments.refunds.list({payment_intent:payment.id,limit:100,...(after?{starting_after:after}:{})},options);
    refunds.push(...page.data);after=page.has_more?page.data.at(-1)?.id:null;
    if(page.has_more&&!after)throw issue('Stripe returned an incomplete refund history.');
  }while(after);
  const succeeded=refunds.filter(r=>r.status==='succeeded').reduce((sum,r)=>sum+r.amount,0);
  const reserved=refunds.filter(r=>!['failed','canceled'].includes(r.status)).reduce((sum,r)=>sum+r.amount,0);
  return {payment,refunds,succeeded,remaining:Math.max(0,order.total_minor-reserved)};
}
const terminalRefund=r=>['failed','canceled'].includes(r?.status);
function cancellationRefund(refunds,orderId,knownId){
  const ours=refunds.filter(r=>r.metadata?.notai_cancellation===orderId||r.id===knownId);
  let current=ours.find(r=>r.id===knownId)||ours.find(r=>!r.metadata?.retry_after);
  // Follow retry attempts even if Stripe accepted a request before the local write completed.
  for(let step=0;current&&step<ours.length;step++){
    const next=ours.find(r=>r.metadata?.retry_after===current.id);
    if(!next)break;current=next;
  }
  return current;
}
export async function reviewCancellation(store,payments,id){
  const {order,cancellation}=await orderData(store,id);
  if(!cancellation&&(!['paid','partially_refunded','refunded'].includes(order.payment_status)||
      !['unfulfilled','in_production','cancelled'].includes(order.fulfillment_status)))
    throw issue('Cancellation is available for paid orders that have not shipped.');
  const shipments=await checked(store.from('shipments').select('id').eq('order_id',id).limit(1));
  if(shipments.length)throw issue('This order has already shipped. Review its return and refund in Stripe.');
  const payment=await paymentRefunds(payments,order);
  const latest=cancellationRefund(payment.refunds,id,cancellation?.refund_id);
  return {retry_refund_id:terminalRefund(latest)&&payment.remaining>0?latest.id:null,order_number:order.order_number,currency:order.currency,paid_minor:order.total_minor,
    refunded_minor:payment.succeeded,refund_minor:payment.remaining,credit_minor:order.credit_minor,
    pending_minor:payment.refunds.filter(r=>!['failed','canceled','succeeded'].includes(r.status)).reduce((sum,r)=>sum+r.amount,0),
    cancellation:cancellation?{state:cancellation.state,reason:cancellation.reason,refund_status:latest?.status||cancellation.refund_status}:null};
}
async function reconcile(store,payments,order,cancellation){
  const payment=await paymentRefunds(payments,order);
  if(payment.succeeded>order.refunded_minor){
    await checked(store.rpc('process_payment',{p_event:'cancel-refund:'+order.id+':'+payment.succeeded,
      p_order:order.id,p_kind:'refund',p_reference:payment.payment.latest_charge.id,p_intent:order.stripe_payment_intent,
      p_amount:payment.succeeded,p_tax:0,p_currency:order.currency,p_shipping:{}}));
  }
  const refund=cancellationRefund(payment.refunds,order.id,cancellation.refund_id);
  const complete=payment.succeeded===order.total_minor;
  await checked(store.rpc('sync_cancellation_refund',{p_order:order.id,p_previous:cancellation.refund_id||null,
    p_refund:refund?.id||null,p_status:refund?.status||null,p_complete:complete}));
  return {state:complete?'complete':'refund_pending',refund_status:refund?.status||null,refund};
}
export async function cancelAndRefund(store,payments,providerFor,id,ownerId,body){
  if(body.confirmed!==true||!Number.isSafeInteger(body.refund_minor)||body.refund_minor<0||
     typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>500)
    throw issue('Confirm the refund amount and enter a cancellation reason.',400);
  const review=await reviewCancellation(store,payments,id);
  if(review.refund_minor!==body.refund_minor)throw issue('The refundable amount changed. Review the order again.');
  const lease=randomUUID();
  const cancellation=await checked(store.rpc('claim_order_cancellation',{p_order:id,p_owner:ownerId,
    p_reason:body.reason,p_amount:body.refund_minor,p_lease:lease}));
  if(cancellation.state==='complete')return {state:'complete'};
  try{
    const {order}=await orderData(store,id);
    if(!cancellation.supplier_cancelled_at){
      const submission=await checked(store.from('printful_submissions').select('provider_id').eq('order_id',id).maybeSingle());
      const items=await checked(store.from('order_items').select('product_snapshot').eq('order_id',id));
      if(submission||items.some(i=>i.product_snapshot?.fulfillment_provider==='Printful')){
        const provider=providerFor(),path='/orders/'+(submission?.provider_id||'@'+externalId(id));
        let remote=await provider.call('GET',path,null,{allowMissing:true});
        if(remote){
          verifyIdentity(remote,id,provider.storeId);
          if(submission?.provider_id&&Number(submission.provider_id)!==remote.id)throw issue('The linked Printful order changed.');
          if((remote.shipments||[]).some(s=>s.shipped_at)||!['draft','pending','failed','canceled'].includes(remote.status))
            throw Object.assign(issue('Printful has already advanced this order. Cancellation was declined. Contact Printful before trying again.'),{declined:true});
          if(remote.status!=='canceled'){
            await provider.call('DELETE','/orders/'+remote.id);
            remote=await provider.call('GET',path,null,{allowMissing:true});
            if(remote){verifyIdentity(remote,id,provider.storeId);if(remote.status!=='canceled')throw issue('Printful has not confirmed cancellation yet. Check again before refunding.');}
          }
        }
      }
      await checked(store.rpc('stop_cancelled_order',{p_order:id,p_lease:lease}));
    }
    let result=await reconcile(store,payments,order,cancellation);
    if(result.state==='complete')return {state:'complete'};
    const retry=terminalRefund(result.refund)&&body.retry_refund_id===result.refund.id;
    if(body.retry_refund_id&&!retry&&result.refund?.id===body.retry_refund_id)throw issue('The refund changed. Review it again.');
    if(!result.refund||retry){
      const current=await paymentRefunds(payments,order);
      if(current.refunds.some(r=>!['failed','canceled','succeeded'].includes(r.status)))
        throw issue('Stripe has a pending refund. Check its status before requesting another.');
      const latest=cancellationRefund(current.refunds,id,cancellation.refund_id);
      if(retry&&(!terminalRefund(latest)||latest.id!==body.retry_refund_id))throw issue('This refund attempt changed. Review it again.');
      if((!retry&&(latest||cancellation.refund_id))||current.remaining!==body.refund_minor||!current.remaining||
          current.succeeded!==review.refunded_minor||current.succeeded<order.refunded_minor)
        throw issue('The payment changed during cancellation. Review the refunds in Stripe before continuing.');
      if(!retry&&current.remaining!==cancellation.amount_minor)
        await checked(store.rpc('reconfirm_cancellation_balance',{p_order:id,p_owner:ownerId,p_lease:lease,p_amount:current.remaining}));
      const refund=await payments.refunds.create({payment_intent:order.stripe_payment_intent,
        amount:current.remaining,metadata:{notai_cancellation:id,...(retry?{retry_after:latest.id}:{})}},
        {...options,idempotencyKey:'notai-cancel:'+id+(retry?':after:'+latest.id:'')});
      await checked(store.rpc('sync_cancellation_refund',{p_order:id,p_previous:result.refund?.id||null,p_refund:refund.id,p_status:refund.status,p_complete:false}));
      result=await reconcile(store,payments,order,{...cancellation,refund_id:refund.id});
    }
    return {state:terminalRefund(result.refund)?'refund_failed':result.state,refund_status:result.refund_status};
  }catch(error){
    if(error.declined)await checked(store.rpc('decline_order_cancellation',{p_order:id,p_lease:lease}));
    throw error;
  }finally{
    await store.from('order_cancellations').update({lease_id:null,lease_until:null}).eq('order_id',id).eq('lease_id',lease);
  }
}
export async function reconcileCancellations(store,payments){
  const rows=await checked(store.from('order_cancellations').select('order_id,refund_id')
    .eq('state','refund_pending').order('checked_at',{nullsFirst:true}).limit(5));
  let failed=0;
  for(const row of rows){
    try{const {order,cancellation}=await orderData(store,row.order_id);await reconcile(store,payments,order,cancellation);}
    catch{
      failed++;
      await store.from('order_cancellations').update({checked_at:new Date().toISOString()}).eq('order_id',row.order_id);
    }
  }
  return {checked:rows.length,failed};
}
