import {canonicalOrigin} from './server.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function trackingLink(job,order){
  try{const u=new URL(job.tracking_url);if(u.protocol==='https:'&&!u.username&&!u.password)return u.href;}catch{}
  const carrier=String(job.carrier||'').trim().toLowerCase(),n=encodeURIComponent(job.tracking_number||'');
  const bases={ups:'https://www.ups.com/track?tracknum=',usps:'https://tools.usps.com/go/TrackConfirmAction?tLabels=',fedex:'https://www.fedex.com/fedextrack/?trknbr='};
  return n&&Object.hasOwn(bases,carrier)?bases[carrier]+n:order+'#shipments';
}
export function shipmentMessage(job,replyTo){
  const order=canonicalOrigin+'/order.html?id='+encodeURIComponent(job.order_id),track=trackingLink(job,order);
  const title='Your package for order #'+job.order_number+' has shipped',detail=[job.carrier,job.tracking_number].filter(Boolean).join(' · ');
  return {from:'Not AI, Just I. <orders@notify.notaijusti.com>',to:[job.email],reply_to:replyTo,subject:title,
    text:['Not AI, Just I.',title,detail,'Track package: '+track,'View my order: '+order,'Questions? Reply to this email.'].filter(Boolean).join('\n\n'),
    html:'<div style="max-width:520px;font:16px/1.55 Arial,sans-serif;color:#192e29"><p style="font-weight:bold;color:#176858">Not AI, Just I.</p><h1 style="font-size:24px">'+escape(title)+'</h1><p>'+escape(detail)+'</p><p><a href="'+escape(track)+'">Track package</a></p><p><a href="'+escape(order)+'">View my order</a></p><p>Questions? Reply to this email.</p></div>'};
}
async function sendMail(message,id,key){
  const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(9000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'shirt-shipment/'+id},body:JSON.stringify(message)});
  if(!response.ok){const error=new Error('Email service returned '+response.status);error.review=[400,401,403,409,422].includes(response.status);throw error;}
  const data=await response.json();if(!data.id)throw new Error('Email receipt unavailable.');return data.id;
}
export async function dispatchShipments(store,order=null,{env=process.env,send=sendMail}={}){
  if(env.VERCEL_ENV!=='production')return {state:'disabled'};
  if(!env.RESEND_API_KEY||!env.NOTAI_SUPPORT_EMAIL)return {state:'unconfigured'};
  const claims=await store.rpc('claim_shipment_emails',{p_order:order});if(claims.error)throw claims.error;
  let sent=0,failed=0;
  async function finish(job,changes){
    const result=await store.from('shipment_email_deliveries').update({...changes,lease:null,lease_until:null}).eq('shipment_id',job.shipment).eq('lease',job.lease);
    if(result.error)throw result.error;
  }
  async function deliver(job){
    try{
      if(!job.email&&!job.message){await finish(job,{state:'review'});failed++;return;}
      const result=await store.rpc('begin_shipment_email',{p_shipment:job.shipment,p_lease:job.lease,p_message:job.message||shipmentMessage(job,env.NOTAI_SUPPORT_EMAIL)});
      if(result.error)throw result.error;if(!result.data)return;
      const receipt=await send(result.data,job.shipment,env.RESEND_API_KEY);
      await finish(job,{state:'sent',sent_at:new Date().toISOString(),provider_id:receipt});sent++;
    }catch(error){
      failed++;
      await finish(job,{state:error.review?'review':'pending',next_attempt:new Date(Date.now()+60000).toISOString()});
    }
  }
  for(let i=0;i<claims.data.length;i+=3)await Promise.all(claims.data.slice(i,i+3).map(deliver));
  return {state:'processed',sent,failed};
}
export async function dispatchQuietly(store,order){try{return await dispatchShipments(store,order);}catch{return {state:'retry_pending'};}}
