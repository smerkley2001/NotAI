import {canonicalOrigin} from './server.js';
import {sendTransactionalEmail} from './transactional-email.js';

export function ownerOrderMessage(job){
  const amount=new Intl.NumberFormat('en-US',{style:'currency',currency:job.currency}).format(job.total_minor/100);
  const subject='New paid order #'+job.order_number;
  const link=canonicalOrigin+'/fulfillment.html?payment=all&production=all#'+job.order_id;
  const details=job.quantity+' '+(Number(job.quantity)===1?'shirt':'shirts')+' · '+amount+' paid';
  return {
    from:'Not AI, Just I. <orders@notify.notaijusti.com>',
    to:[job.email],subject,
    text:[subject,details,'Review this order in the fulfillment desk:',link].join('\n\n')
  };
}

export async function dispatchOwnerOrderEmails(store,order=null,{env=process.env,send=sendTransactionalEmail}={}){
  if(env.VERCEL_ENV!=='production')return {sent:0,failed:0};
  if(!env.RESEND_API_KEY)throw new Error('Owner order email is not configured.');
  const {data:jobs,error}=await store.rpc('claim_owner_order_emails',{p_order:order});
  if(error)throw error;
  let sent=0,failed=0;
  async function deliver(job){
    const update=changes=>store.from('owner_order_emails').update(changes).eq('id',job.id).eq('lease',job.lease);
    async function finish(changes){
      const saved=await update({...changes,lease:null,lease_until:null});
      if(saved.error)throw saved.error;
    }
    if(!job.email||(job.message&&job.message.to[0]!==job.email)){
      // Never send a saved message to a former owner address.
      await finish({state:'review'});failed++;return;
    }
    const message=job.message||ownerOrderMessage(job);
    if(!job.message){
      const saved=await update({message,first_attempt:new Date().toISOString()}).select('id').maybeSingle();
      if(saved.error)throw saved.error;
      if(!saved.data)return;
    }
    let receipt;
    try{
      receipt=await send(message,'owner-paid-order/'+job.id,env.RESEND_API_KEY);
    }catch(error){
      const retry={state:error.review?'review':'pending',next_attempt:new Date(Date.now()+60000).toISOString()};
      // A rate-limit response explicitly rejects this request. A first clean rejection can be retried later.
      if(error.status===429&&!job.first_attempt)Object.assign(retry,{message:null,first_attempt:null});
      await finish(retry);failed++;return;
    }
    await finish({state:'sent',sent_at:new Date().toISOString(),provider_id:receipt});sent++;
  }
  for(let i=0;i<jobs.length;i+=3)await Promise.all(jobs.slice(i,i+3).map(deliver));
  if(order&&!failed){
    // Keep the payment webhook retrying while a recipient's delivery is leased or scheduled.
    const waiting=await store.from('owner_order_emails').select('id',{head:true,count:'exact'})
      .eq('order_id',order).in('state',['pending','sending']);
    if(waiting.error)throw waiting.error;
    if(waiting.count)return {sent,failed:waiting.count};
  }
  return {sent,failed};
}

// The paid order and its email queue entries have already committed before delivery starts.
export async function tryOwnerOrderEmails(store,order=null){
  try{return await dispatchOwnerOrderEmails(store,order);}
  catch{return {sent:0,failed:1};}
}
