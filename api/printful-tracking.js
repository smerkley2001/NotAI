import {db,noStore,respondError,stripe} from '../lib/server.js';
import {checkStripePayment} from '../lib/printful-orders.js';
import {printfulClient} from '../lib/printful.js';
import {sameSecret,hookKey,ensureTrackingHook,receiveTracking,catchUp} from '../lib/printful-tracking.js';

export default async function handler(req,res){
  noStore(res);
  try{
    const secret=process.env.CRON_SECRET;
    const verify=order=>checkStripePayment(stripe(),order);
    if(req.method==='GET'){
      if(!secret||!sameSecret(req.headers.authorization,'Bearer '+secret))return res.status(401).end();
      const provider=printfulClient(),store=db();
      let webhook;
      try{webhook=await ensureTrackingHook(provider,secret);}catch{webhook='unavailable';}
      const result=await catchUp(store,provider,verify);
      return res.status(webhook==='unavailable'||result.failed?503:200).json({webhook,...result});
    }
    if(req.method!=='POST')return res.status(405).end();
    if(!secret||!sameSecret(req.query.hook,hookKey(secret)))return res.status(401).end();
    const event=typeof req.body==='string'?JSON.parse(req.body):req.body;
    const result=await receiveTracking(db(),printfulClient(),event,verify);
    return res.status(200).json({result});
  }catch(error){return respondError(res,error);}
}
