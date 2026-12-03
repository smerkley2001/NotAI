import {canonicalOrigin} from './server.js';

export async function sendDisputeAlerts(store,disputeId=null){
  if(process.env.VERCEL_ENV!=='production'||!process.env.RESEND_API_KEY)return;
  let query=store.from('order_disputes').select('dispute_id,order_id,status,evidence_due,notice_version,orders(order_number)').is('notice_sent_at',null);
  if(disputeId)query=query.eq('dispute_id',disputeId);
  const pending=await query.order('updated_at').limit(5);
  if(pending.error)throw pending.error;
  if(!pending.data.length)return;
  const recipients=await store.rpc('dispute_alert_recipients');
  if(recipients.error||!recipients.data?.length)throw new Error('No owner alert recipient');
  for(const d of pending.data){
    const subject='Payment dispute update for order #'+d.orders.order_number;
    const text=[subject,'Stripe status: '+d.status.replaceAll('_',' '),
      d.evidence_due?'Evidence deadline: '+new Date(d.evidence_due).toUTCString():'',
      'Fulfillment desk: '+canonicalOrigin+'/fulfillment.html?payment=all&production=all#'+d.order_id,
      'Review evidence: https://dashboard.stripe.com/disputes/'+encodeURIComponent(d.dispute_id)].filter(Boolean).join('\n\n');
    const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(7000),
      headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'dispute/'+d.notice_version},
      body:JSON.stringify({from:'Not AI, Just I. <orders@notify.notaijusti.com>',to:recipients.data,subject,text})});
    if(!response.ok)throw new Error('Dispute alert delivery pending');
    const saved=await store.from('order_disputes').update({notice_sent_at:new Date().toISOString()}).eq('dispute_id',d.dispute_id).eq('notice_version',d.notice_version);
    if(saved.error)throw saved.error;
  }
}
