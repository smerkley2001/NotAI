import {tryCustomerEmails} from '../lib/customer-email.js';
import {growthEnabled} from '../lib/growth-measurement.js';
import {tryOwnerOrderEmails} from '../lib/owner-order-email.js';
import {dispatchQuietly} from '../lib/shipment-email.js';
import {reconcileCancellations} from '../lib/order-cancellation.js';
import {db,noStore,respondError,stripe} from '../lib/server.js';
import {checkStripePayment} from '../lib/printful-orders.js';
import {printfulClient} from '../lib/printful.js';
import {sameSecret,hookKey,ensureTrackingHook,receiveTracking,catchUp} from '../lib/printful-tracking.js';

import {sendDisputeAlerts} from '../lib/dispute-alerts.js';
export default async function handler(req,res){
  noStore(res);
  try{
    const secret=process.env.CRON_SECRET;
    const verify=order=>checkStripePayment(stripe(),order);
    if(req.method==='GET'){
      if(!secret||!sameSecret(req.headers.authorization,'Bearer '+secret))return res.status(401).end();
      const provider=printfulClient(),store=db();
      const [ownerMail,alertFailure]=await Promise.all([tryOwnerOrderEmails(store),sendDisputeAlerts(store).then(()=>false,()=>true)]);
      const cancellations=await reconcileCancellations(store,stripe());
      let webhook;
      try{webhook=await ensureTrackingHook(provider,secret);}catch{webhook='unavailable';}
      const mail=await dispatchQuietly(store);
      const result=await catchUp(store,provider,verify);
      if(result.checked)await dispatchQuietly(store);
      const customerMail=await tryCustomerEmails(store);
      if(growthEnabled())try{await store.rpc('prune_growth_records').abortSignal(AbortSignal.timeout(2500));}catch{}
      return res.status(webhook==='unavailable'||result.failed||cancellations.failed||alertFailure||ownerMail.failed?503:200).json({webhook,mail,ownerMail,customerMail,cancellations,...result});
    }
    if(req.method!=='POST')return res.status(405).end();
    if(!secret||!sameSecret(req.query.hook,hookKey(secret)))return res.status(401).end();
    const event=typeof req.body==='string'?JSON.parse(req.body):req.body;
    const store=db();const result=await receiveTracking(store,printfulClient(),event,verify);
    if(result==='updated'){
      const [mail]=await Promise.all([dispatchQuietly(store),tryCustomerEmails(store)]);
      if(mail.failed||mail.state==='retry_pending'){res.setHeader('Retry-After','90');return res.status(503).json({result,mail:'retry_pending'});}
    }
    return res.status(200).json({result});
  }catch(error){return respondError(res,error);}
}
