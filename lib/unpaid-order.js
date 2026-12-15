import {paymentArguments} from './payment.js';
import {tryOwnerOrderEmails} from './owner-order-email.js';
import {tryCustomerEmails} from './customer-email.js';
import {ensureOrderPrintFiles} from './order-print-files.js';

// Only the server's completed provider scan can offer an idempotent replay.
const noSession=Symbol('verified empty session list');
const hour=3600000;
const started=order=>Date.parse(order.checkout_reopened_at||order.created_at);
const conflict=message=>Object.assign(new Error(message),{status:409});
const providerBusy=()=>Object.assign(new Error('Payment status could not be verified. Please check again in a moment.'),{status:503});
const options={timeout:12000,maxNetworkRetries:0};

export function localOrderState(order){
  if(order.payment_status==='failed'&&order.fulfillment_status==='cancelled')return 'cancelled';
  if(!['failed','pending'].includes(order.payment_status)||order.fulfillment_status!=='unfulfilled')return 'finished';
  if(order.stripe_payment_intent)return 'processing';
  return null;
}

function matches(session,order){
  return session.client_reference_id===order.id&&session.metadata?.order_id===order.id&&
    Number(session.metadata.checkout_generation||0)===order.checkout_generation;
}

export function unpaidState(order,session){
  const local=localOrderState(order);
  if(local)return local;
  if(!session){
    if(!order.checkout_session_requested||order.payment_status!=='pending')return 'unpaid';
    if(order[noSession]&&Date.now()-started(order)<23*hour)return 'retryable';
    return 'uncertain';
  }
  if(!matches(session,order))throw providerBusy();
  if(session.payment_status!=='unpaid')return 'processing';
  if(session.status==='open')return 'unpaid';
  if(session.status==='expired')return 'expired';
  // Delayed payment methods can complete Checkout before a payment settles.
  if(session.status==='complete'&&order.payment_status==='failed'&&
    ['requires_payment_method','canceled'].includes(session.payment_intent?.status))return 'expired';
  return 'processing';
}

async function retrieve(stripe,id){
  try{return await stripe.checkout.sessions.retrieve(id,{expand:['payment_intent']},options);}
  catch{throw providerBusy();}
}

export async function inspectCheckout(store,stripe,order){
  const local=localOrderState(order);
  if(local&&local!=='processing')return null;
  if(order.stripe_session_id)return retrieve(stripe,order.stripe_session_id);
  if(!order.checkout_session_requested||order.payment_status==='failed')return null;
  // A provider timeout can precede the local write of the session ID. Reattach only a positive match.
  if(Date.parse(order.checkout_lease_until)>Date.now())return null;
  const found=await providerRecord(stripe.checkout.sessions,order,s=>{
    if(s.client_reference_id!==order.id&&s.metadata?.order_id!==order.id)return false;
    if(matches(s,order))return true;
    // An older generation is retired. A partial identity match is not evidence of absence.
    if(s.metadata?.order_id===order.id&&s.client_reference_id===order.id&&
       Number(s.metadata.checkout_generation||0)<order.checkout_generation)return false;
    throw providerBusy();
  });
  if(!found){
    order[noSession]=true;
    return null;
  }
  const verified=await retrieve(stripe,found.id);
  if(verified.id!==found.id||!matches(verified,order))throw providerBusy();
  await attachVerifiedSession(store,order,verified);
  return verified;
}

// Call only with a Stripe API result or a signature-verified Stripe event.
export async function attachVerifiedSession(store,order,session){
  if(!session.id||!matches(session,order)||order.stripe_session_id||!order.checkout_session_requested||
     localOrderState(order)||Date.parse(order.checkout_lease_until)>Date.now())throw providerBusy();
  const saved=await store.from('orders').update({stripe_session_id:session.id}).eq('id',order.id)
    .eq('checkout_generation',order.checkout_generation).eq('payment_status','pending').eq('checkout_session_requested',true)
    .is('stripe_session_id',null).is('stripe_payment_intent',null).select('id').maybeSingle();
  if(saved.error||!saved.data)throw conflict('Checkout changed. Refresh its payment status.');
  order.stripe_session_id=session.id;
}

async function providerRecord(resource,order,match){
  const gte=Math.floor(started(order)/1000)-60,deadline=Date.now()+12000;
  if(!Number.isFinite(gte)||gte>Math.floor(Date.now()/1000))throw providerBusy();
  let after;
  const seen=new Set();
  for(;;){
    let result;
    const timeout=deadline-Date.now();
    if(timeout<=0)throw providerBusy();
    try{result=await resource.list({limit:100,created:{gte},...(after?{starting_after:after}:{})},{...options,timeout});}
    catch{throw providerBusy();}
    if(!Array.isArray(result?.data)||typeof result.has_more!=='boolean')throw providerBusy();
    const found=result.data.find(match);
    if(found)return found;
    if(!result.has_more)return null;
    after=result.data.at(-1)?.id;
    if(!after||seen.has(after))throw providerBusy();
    seen.add(after);
  }
}

export async function reviewMissingCheckout(store,stripe,order,owner,decision){
  if(localOrderState(order)||order.stripe_session_id||!order.checkout_session_requested||!order[noSession])return {state:'changed'};
  const latest=Math.max(started(order),Date.parse(order.checkout_requested_at));
  if(!Number.isFinite(latest)||Date.now()-latest<25*hour)return {state:'waiting'};
  const intent=await providerRecord(stripe.paymentIntents,order,p=>p.metadata?.order_id===order.id);
  if(intent)return {state:'processing'};
  if(!decision)return {state:'verify',generation:order.checkout_generation,requested:order.checkout_requested_at};
  if(decision.confirmed!==true||decision.generation!==order.checkout_generation||decision.requested!==order.checkout_requested_at)
    throw conflict('The payment attempt changed. Check Stripe again.');
  const result=await store.rpc('release_missing_checkout',{p_order:order.id,p_generation:decision.generation,
    p_requested:decision.requested,p_owner:owner});
  if(result.error||result.data!==true)throw conflict('The reservation could not be released. Refresh this order and check Stripe.');
  return {state:'released'};
}

export async function reconcilePayment(store,order,session){
  const state=unpaidState(order,session);
  if(!session||!matches(session,order)||session.id!==order.stripe_session_id||order.payment_status!=='pending')return {state};
  const paid=state==='processing'&&session.status==='complete'&&session.payment_status==='paid';
  const expired=state==='expired'&&session.status==='expired';
  if(!paid&&!expired)return {state};
  const type=paid?'checkout.session.completed':'checkout.session.expired';
  const args=paymentArguments({type,data:{object:session}},order);
  const result=await store.rpc('process_payment',{p_event:'customer_refresh_'+session.id,p_order:order.id,
    p_currency:session.currency.toUpperCase(),...args});
  if(result.error)throw providerBusy();
  if(paid)await Promise.all([tryOwnerOrderEmails(store,order.id),ensureOrderPrintFiles(store,order.id),tryCustomerEmails(store,order.id)]);
  return {state:paid?'finished':'expired'};
}

async function closeSession(stripe,order,session){
  if(session?.status!=='open')return session;
  try{return await stripe.checkout.sessions.expire(session.id,{},options);}
  catch{
    // It may have expired or completed between the read and the request.
    const current=await retrieve(stripe,session.id);
    if(current.status==='open')throw providerBusy();
    return current;
  }
}

async function transition(store,user,order,action){
  const result=await store.rpc('change_unpaid_checkout',{p_order:order.id,p_auth_user:user.id,
    p_session:order.stripe_session_id,p_generation:order.checkout_generation,p_action:action});
  if(result.error){
    if(result.error.code==='P0001')throw conflict(result.error.message);
    throw providerBusy();
  }
  return result.data;
}

export async function recoverOrder({action,order,user,store,stripe,session,verifySelection,openSession}){
  let state=unpaidState(order,session);
  if(state==='retryable'&&action!=='resume')return {state};
  if(action==='status'||['finished','cancelled','processing','uncertain'].includes(state))return {state};
  if(action==='cancel'||action==='replace'){
    session=await closeSession(stripe,order,session);
    state=unpaidState(order,session);
    if(session&&state!=='expired')return {state:state==='unpaid'?'processing':state};
    await transition(store,user,order,action);
    return {state:'cancelled'};
  }
  await verifySelection();
  if(session?.status==='open'&&order.payment_status==='pending'){
    if(!session.url)throw providerBusy();
    return {state:'checkout',url:session.url};
  }
  if(order.payment_status==='failed'&&session?.status==='open'){
    session=await closeSession(stripe,order,session);
    if(unpaidState(order,session)!=='expired')return {state:'processing'};
  }
  if(session||order.payment_status==='failed')order=await transition(store,user,order,'renew');
  const fresh=await openSession(order);
  return {state:'checkout',url:fresh.url};
}
