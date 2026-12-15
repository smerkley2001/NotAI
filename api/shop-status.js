import {noStore,respondError,db} from '../lib/server.js';
import {settings,readiness,orderAccess} from '../lib/shop.js';

export default async function handler(req,res){
  noStore(res);
  if(req.method!=='GET')return res.status(405).end();
  try{
    const r=readiness(),closed='Ordering is not open yet. Your design can still be saved.';
    // The existing customer-facing shipment reply address is optional public contact information.
    const reply=process.env.NOTAI_SUPPORT_EMAIL||'';
    const support_email=/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(reply)?reply:null;
    if(!r.database)return res.status(200).json({ordering_open:false,shipping_minor:null,message:closed,support_email});
    const shop=await settings(db());
    const access=await orderAccess(req,shop,r);
    return res.status(200).json({
      ordering_open:access!=='closed',owner_pilot:access==='owner',shipping_minor:shop.shipping_minor,
      fulfillment_note:shop.fulfillment_note,support_email,message:access==='closed'?closed:'US delivery. Tax is calculated in secure checkout.'
    });
  }catch(e){respondError(res,e);}
}
