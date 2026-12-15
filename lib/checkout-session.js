import {randomUUID} from 'node:crypto';

const retry = () => Object.assign(new Error('Checkout is still being confirmed. Please try again shortly using this same selection.'), {status:503});
const restart = () => Object.assign(new Error('This checkout could not continue. Please try again to start a fresh checkout.'), {status:409,checkout_state:'restart'});
const requestOptions = {timeout:20000, maxNetworkRetries:0};

// A network failure or server error can hide a successfully created session.
// Only a first attempt with an explicit rejection can safely release its reservation.
function rejected(error) {
  return ['StripeInvalidRequestError','StripeAuthenticationError','StripePermissionError'].includes(error.type) &&
    !String(error.code || '').startsWith('idempotency') &&
    [400,401,403,404,422].includes(error.statusCode);
}

export async function checkoutSession({store,payments,user,body,order,returnOrigin}) {
  const attempt = randomUUID();
  const claim = await store.rpc('claim_checkout', {p_order:order.id,p_auth_user:user.id,p_attempt:attempt});
  if(claim.error?.code==='P0002')throw Object.assign(new Error('Your 24-hour price hold has ended. Open this order to review current prices.'),{status:409,checkout_state:'finished',order_id:order.id});
  if (claim.error || !claim.data) throw retry();

  const generation=claim.data.generation||0;
  if(order.checkout_generation!=null&&generation!==order.checkout_generation){
    await store.rpc('finish_checkout_attempt',{p_order:order.id,p_attempt:attempt,p_abandon:false,p_expired_session:null});
    throw retry();
  }
  const sessionKey='notai-order-'+order.id+(generation?'-'+generation:'');
  const requestedBefore = claim.data.session_requested;
  const sessionId = claim.data.session_id;
  let requestedNow = false;
  let bound = Boolean(sessionId);
  let released = false;
  let session;
  const finish = async (abandon=false, expiredSession=null) => {
    const result = await store.rpc('finish_checkout_attempt', {
      p_order:order.id,p_attempt:attempt,p_abandon:abandon,p_expired_session:expiredSession
    });
    if (result.error || !result.data) throw retry();
    released = true;
  };

  try {
    if (sessionId) {
      session = await payments.checkout.sessions.retrieve(sessionId, {}, requestOptions);
    } else {
      let discounts = [];
      if (order.credit_minor > 0) {
        const coupon = await payments.coupons.create({
          amount_off:order.credit_minor,currency:order.currency.toLowerCase(),
          duration:'once',name:'NotAI store credit'
        }, {...requestOptions,idempotencyKey:'notai-credit-'+order.id+(generation?'-'+generation:'')});
        discounts = [{coupon:coupon.id}];
      }

      // Record this before the provider call so a timeout remains recoverable.
      const started = await store.from('orders').update({checkout_session_requested:true})
        .eq('id',order.id).eq('checkout_attempt_id',attempt).eq('payment_status','pending').select('id').single();
      if (started.error) throw retry();
      requestedNow = true;
      session = await payments.checkout.sessions.create({
        mode:'payment',discounts,customer_email:order.contact_email,
        client_reference_id:order.id,metadata:{order_id:order.id,...(generation?{checkout_generation:String(generation)}:{})},
        payment_intent_data:{metadata:{order_id:order.id},receipt_email:order.contact_email},
        line_items:[{
          price_data:{currency:order.currency.toLowerCase(),unit_amount:order.subtotal_minor/body.quantity,
            tax_behavior:'exclusive',product_data:{name:'Not AI, Just I — personalized shirt',tax_code:'txcd_30011000'}},
          quantity:body.quantity
        }],
        shipping_address_collection:{allowed_countries:['US']},
        shipping_options:[{shipping_rate_data:{type:'fixed_amount',
          fixed_amount:{amount:order.shipping_minor,currency:order.currency.toLowerCase()},
          display_name:order.shipping_minor===0?'U.S. shipping included':'Shipping',tax_behavior:'exclusive',tax_code:'txcd_92010001'}}],
        automatic_tax:{enabled:true},
        success_url:returnOrigin+'/order.html?id='+order.id,
        // Return to the reserved snapshot. Editing a new selection would strand
        // the current session, including any reserved credit or gift.
        cancel_url:returnOrigin+'/order.html?id='+order.id
      }, {...requestOptions,idempotencyKey:sessionKey});

      const update = await store.from('orders').update({stripe_session_id:session.id})
        .eq('id',order.id).eq('checkout_attempt_id',attempt).eq('payment_status','pending').select('id').single();
      if (update.error) throw retry();
      bound = true;
    }

    if (session.status === 'expired') {
      await finish(true,session.id);
      throw Object.assign(new Error('This payment link has expired. Open your order to continue payment or cancel it.'),{status:409,checkout_state:'finished',order_id:order.id});
    }
    if (session.status !== 'open' || !session.url) {
      await finish();
      throw Object.assign(new Error('This checkout has already finished. Check your orders.'),{status:409,checkout_state:'finished',order_id:order.id});
    }
    await finish();
    return session;
  } catch (error) {
    if (released) throw error;
    const canAbandon = !bound && !requestedBefore && (!requestedNow || rejected(error));
    await finish(canAbandon);
    if (canAbandon) throw restart();
    throw Object.assign(retry(),{checkout_state:'checking',order_id:order.id});
  }
}
