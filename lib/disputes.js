const types=new Set(['charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated']);
export const isDisputeEvent=type=>types.has(type);

// Re-read Stripe so a retried or delayed notification carries the current decision and balance.
export async function recordDispute(store,payments,event){
  const dispute=await payments.disputes.retrieve(event.data.object.id);
  const intent=typeof dispute.payment_intent==='string'?dispute.payment_intent:dispute.payment_intent?.id;
  if(!intent)throw new Error('Dispute payment is missing');
  const order=await store.from('orders').select('id').eq('stripe_payment_intent',intent).maybeSingle();
  if(order.error)throw order.error;
  if(!order.data){
    const payment=await payments.paymentIntents.retrieve(intent);
    if(payment.metadata?.order_id)throw new Error('Order payment reconciliation pending');
    return;
  }
  if(!Array.isArray(dispute.balance_transactions)||dispute.balance_transactions.some(t=>!Number.isSafeInteger(t.net)||t.currency!==dispute.currency))throw new Error('Dispute balance requires reconciliation');
  const result=await store.rpc('record_order_dispute',{p_order:order.data.id,p_intent:intent,p_id:dispute.id,p_status:dispute.status,
    p_amount:dispute.amount,p_currency:dispute.currency.toUpperCase(),p_net:dispute.balance_transactions.reduce((n,t)=>n+t.net,0),
    p_due:dispute.evidence_details?.due_by?new Date(dispute.evidence_details.due_by*1000).toISOString():null,p_event_time:event.created});
  if(result.error)throw result.error;
}

export async function paymentClearOfDisputes(payments,charge){
  if(!charge.disputed)return true;
  if(!payments.disputes?.list||!charge.id)return false;
  const page=await payments.disputes.list({charge:charge.id,limit:100});
  return !page.has_more&&page.data.length>0&&page.data.every(d=>['won','warning_closed','prevented'].includes(d.status));
}
