import {attachVerifiedSession} from '../lib/unpaid-order.js';
import {tryCustomerEmails} from '../lib/customer-email.js';
import {tryOwnerOrderEmails} from '../lib/owner-order-email.js';
import {sendDisputeAlerts} from '../lib/dispute-alerts.js';
import {recordDispute,isDisputeEvent} from '../lib/disputes.js';
import {db,executionGate,stripe,noStore} from '../lib/server.js';import {paymentArguments} from '../lib/payment.js';
import {ensureOrderPrintFiles} from '../lib/order-print-files.js';
import {paymentRefunds} from '../lib/order-cancellation.js';
export const config={api:{bodyParser:false}};
export default async function handler(req,res){noStore(res);if(req.method!=='POST')return res.status(405).end();let event;try{executionGate();if(!process.env.STRIPE_WEBHOOK_SECRET)return res.status(503).json({error:'Webhook not configured'});const chunks=[];let bytes=0;for await(const c of req){bytes+=c.length;if(bytes>1048576)return res.status(413).end();chunks.push(c);}event=stripe().webhooks.constructEvent(Buffer.concat(chunks),req.headers['stripe-signature'],process.env.STRIPE_WEBHOOK_SECRET);}catch{return res.status(400).json({error:'Invalid webhook'});}
 if(event.livemode!==/^(sk|rk)_live_/.test(process.env.STRIPE_SECRET_KEY))return res.status(400).json({error:'Wrong payment mode'});
 if(isDisputeEvent(event.type)){try{const store=db();await recordDispute(store,stripe(),event);await sendDisputeAlerts(store,event.data.object.id);return res.status(200).json({received:true});}catch{return res.status(500).json({error:'Dispute reconciliation pending'});}}
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','checkout.session.async_payment_failed','charge.refunded'].includes(event.type))return res.status(200).json({received:true});
 try{const store=db();const obj=event.data.object;let lookup=store.from('orders').select('*');if(event.type==='charge.refunded')lookup=lookup.eq('stripe_payment_intent',typeof obj.payment_intent==='string'?obj.payment_intent:obj.payment_intent?.id);else if(obj.metadata?.order_id&&(['checkout.session.expired','checkout.session.async_payment_failed'].includes(event.type)||obj.client_reference_id===obj.metadata.order_id))lookup=lookup.eq('id',obj.metadata.order_id);
  else lookup=lookup.eq('stripe_session_id',obj.id);
  const result=await lookup.single();if(result.error)throw result.error;
  const args=paymentArguments(event,result.data);
  // A signed provider callback can repair a lost create response even if
  // the buyer never returns to the order page. Retired sessions stay retired.
  if(event.type.startsWith('checkout.session.')&&!result.data.stripe_session_id&&
     result.data.payment_status==='pending'&&Number(obj.metadata?.checkout_generation||0)===result.data.checkout_generation){
    await attachVerifiedSession(store,result.data,obj);
  }
  if(args?.p_kind==='refund'){args.p_amount=(await paymentRefunds(stripe(),result.data,{allowDisputed:true})).succeeded;}if(args){const done=await store.rpc('process_payment',{p_event:event.id,p_order:result.data.id,p_currency:obj.currency.toUpperCase(),...args});if(done.error)throw done.error;if(args.p_kind==='paid'){
   const [mail]=await Promise.all([tryOwnerOrderEmails(store,result.data.id),ensureOrderPrintFiles(store,result.data.id),tryCustomerEmails(store,result.data.id)]);
   if(mail.failed)return res.status(503).json({error:'Payment recorded. Owner notification pending.'});
  }}return res.status(200).json({received:true});}catch{return res.status(500).json({error:'Order processing pending; retry required'});}}
