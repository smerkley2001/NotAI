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
  if(!session)return order.checkout_session_requested&&order.payment_status==='pending'?'uncertain':'unpaid';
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
  const start=Math.floor(Date.parse(order.checkout_reopened_at||order.created_at)/1000);
  let after;
  for(let page=0;page<5;page++){
    let result;
    try{result=await stripe.checkout.sessions.list({limit:100,created:{gte:start-60},...(after?{starting_after:after}:{})},options);}
    catch{throw providerBusy();}
    const found=result.data.find(s=>matches(s,order));
    if(found){
      const saved=await store.from('orders').update({stripe_session_id:found.id}).eq('id',order.id)
        .eq('checkout_generation',order.checkout_generation).eq('payment_status','pending').is('stripe_session_id',null).select('id').maybeSingle();
      if(saved.error||!saved.data)throw conflict('Checkout changed. Refresh its payment status.');
      order.stripe_session_id=found.id;
      return retrieve(stripe,found.id);
    }
    if(!result.has_more||!result.data.length)break;
    after=result.data.at(-1).id;
  }
  return null;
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
