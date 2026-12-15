import {canonicalOrigin} from './server.js';
import {sendTransactionalEmail} from './transactional-email.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validMail=value=>typeof value==='string'&&/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value);
const promotional=new Set(['checkout_reminder','story_invite']);
export function customerMessage(context,replyTo,postalAddress){
 if(!context?.eligible||!validMail(context.email)||!validMail(replyTo))throw Error('Recipient unavailable.');
 const kind=context.kind,order=canonicalOrigin+'/order.html?id='+encodeURIComponent(context.order_id||'');
 const amount=new Intl.NumberFormat('en-US',{style:'currency',currency:context.currency||'USD'}).format(Number(context.amount_minor||0)/100);
 const orderLabel='Order #'+context.order_number;
 const templates={
  payment_confirmed:{subject:'Your NotAI order is confirmed',detail:orderLabel+' · '+context.quantity+' '+(Number(context.quantity)===1?'shirt':'shirts')+' · '+amount+' paid. Your exact artwork and unique shirt QR codes are being prepared.',label:'View your order',url:order},
  production_started:{subject:'Your personalized shirt is in production',detail:orderLabel+' has entered production. Shipment details will appear in your order when available.',label:'View your order',url:order},
  delivered:{subject:'Your NotAI order has been delivered',detail:orderLabel+' is marked delivered. Questions about the shirt or delivery? Reply to this email.',label:'View your order',url:order+'#shipments'},
  credit_earned:{subject:'You earned NotAI store credit',detail:amount+' in referral credit was earned. View your account for the current available balance.',label:'See my credits',url:canonicalOrigin+'/credits.html'},
  checkout_reminder:{subject:'Your NotAI shirt is still waiting',detail:orderLabel+' has not been completed. If you still want the shirt, check the available payment options. You can also cancel it from your account.',label:'View payment options',url:order},
  story_invite:{subject:'Would you like to share your shirt story?',detail:'We hope you are enjoying your personalized shirt. If you would like to share a photo and story, you can submit it for optional publication in Real Humans. Real Stories.',label:'Share my story',url:order+'#share-your-story'}
 };
 const t=templates[kind];if(!t)throw Error('Unknown customer notification.');
 const marketing=promotional.has(kind);
 if(marketing&&(!postalAddress||!context.unsubscribe_token))throw Error('Optional mail requires a configured business mailing address and unsubscribe link.');
 const unsubscribe=marketing?canonicalOrigin+'/email-preferences.html#unsubscribe='+encodeURIComponent(context.unsubscribe_token):null;
 const foot=marketing?['You opted in to optional NotAI messages.',postalAddress,'Unsubscribe: '+unsubscribe]:['Questions? Reply to this email.'];
 return {from:'Not AI, Just I. <orders@notify.notaijusti.com>',to:[context.email],reply_to:replyTo,subject:t.subject,
 text:['Not AI, Just I.',t.subject,t.detail,t.label+': '+t.url,...foot].join('\n\n'),
 html:'<div style="max-width:560px;font:16px/1.6 Arial,sans-serif;color:#192e29"><p style="font-weight:bold;color:#176858">Not AI, Just I.</p><h1 style="font-size:24px">'+esc(t.subject)+'</h1><p>'+esc(t.detail)+'</p><p><a href="'+esc(t.url)+'">'+esc(t.label)+'</a></p><p>'+foot.slice(0,marketing?2:1).map(esc).join('<br>')+'</p>'+(unsubscribe?'<p><a href="'+esc(unsubscribe)+'">Unsubscribe from optional emails</a></p>':'')+'</div>'};
}
export function customerEmailEnabled(env=process.env){return env.VERCEL_ENV==='production'&&env.NOTAI_CUSTOMER_EMAIL_ENABLED==='true'&&!!env.RESEND_API_KEY&&validMail(env.NOTAI_SUPPORT_EMAIL);}
export async function dispatchCustomerEmails(store,order=null,{env=process.env,send=sendTransactionalEmail}={}){
 if(!customerEmailEnabled(env))return {state:'disabled',sent:0,failed:0};
 const claims=await store.rpc('claim_customer_email_jobs',{p_order:order,p_limit:order?3:9}).abortSignal(AbortSignal.timeout(2500));
 if(claims.error)throw claims.error;
 let sent=0,failed=0,cancelled=0;
 async function deliver(job){
  const update=async changes=>{const r=await store.from('customer_email_jobs').update(changes).eq('id',job.id).eq('lease',job.lease).select('id').maybeSingle().abortSignal(AbortSignal.timeout(2500));if(r.error)throw r.error;return !!r.data;};
  async function finish(changes){
   const saved=await update({...changes,lease:null,lease_until:null});
   if(!saved||changes.state==='pending'||changes.state==='review')failed++;
   else if(changes.state==='sent')sent++;
   else if(changes.state==='cancelled')cancelled++;
  }
  try{
   const current=await store.rpc('customer_email_context',{p_job:job.id,p_lease:job.lease}).abortSignal(AbortSignal.timeout(2500));
   if(current.error)throw current.error;const ctx=current.data;
   if(!ctx?.eligible){await finish({state:job.first_attempt?'review':'cancelled',...(job.first_attempt?{}:{message:null})});return;}
   if(promotional.has(ctx.kind)&&(!env.NOTAI_MAILING_ADDRESS?.trim()||!ctx.unsubscribe_token)){
    // No marketing emails until the business address and unsubscribe path are configured.
    await finish({state:'review'});return;
   }
   if(job.message&&job.message.to?.[0]!==ctx.email){await finish({state:'review'});return;}
   const message=job.message||customerMessage(ctx,env.NOTAI_SUPPORT_EMAIL,env.NOTAI_MAILING_ADDRESS);
   if(!job.message&&!(await update({message,first_attempt:new Date().toISOString()}))){failed++;return;}
   // Re-read consent and live order state after saving the immutable message, before contacting Resend.
   const verify=await store.rpc('customer_email_context',{p_job:job.id,p_lease:job.lease}).abortSignal(AbortSignal.timeout(2500));
   if(verify.error)throw verify.error;
   if(!verify.data?.eligible||verify.data.email!==message.to[0]||(promotional.has(ctx.kind)&&verify.data.unsubscribe_token!==ctx.unsubscribe_token)){
    await finish({state:job.first_attempt?'review':'cancelled'});return;
   }
   try{
    const receipt=await send(message,'notai-customer/'+job.id,env.RESEND_API_KEY);
    await finish({state:'sent',sent_at:new Date().toISOString(),provider_id:receipt});
   }catch(error){
    await finish({state:error.review?'review':'pending',next_attempt:new Date(Date.now()+5*60000).toISOString(),...(error.status===429&&!job.first_attempt?{first_attempt:null,message:null}:{})});
   }
  }catch{try{await finish({state:'pending',next_attempt:new Date(Date.now()+5*60000).toISOString()});}catch{failed++;}}
 }
 for(let i=0;i<(claims.data||[]).length;i+=3)await Promise.all(claims.data.slice(i,i+3).map(deliver));
 return {state:'processed',sent,failed,cancelled};
}
export async function tryCustomerEmails(store,order=null){try{return await dispatchCustomerEmails(store,order);}catch{return {state:'retry_pending',sent:0,failed:1};}}
