import {linkMeasuredCheckout} from '../lib/growth-measurement.js';
import {checkoutSession} from '../lib/checkout-session.js';
import {availableSelection} from '../lib/checkout-selection.js';
import {settings,readiness,orderAccess} from '../lib/shop.js';
import {db,gate,stripe,authenticated,respondError,noStore,validUuid,checkoutOrigin} from '../lib/server.js';
export default async function handler(req,res){noStore(res);if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}try{
 gate();const returnOrigin=checkoutOrigin();const user=await authenticated(req);const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
 if(!b||!validUuid(b.revision_id)||!validUuid(b.variant_id)||!validUuid(b.request_key)||!Number.isInteger(b.quantity)||b.quantity<1||b.quantity>10||b.proof_confirmed!==true)throw Object.assign(new Error('Review your design, size, and quantity first.'),{status:400});
 const shop=await settings();if(await orderAccess(req,shop,readiness(),user)==='closed')throw Object.assign(new Error('Ordering is not open yet.'),{status:503});const shipping=shop.shipping_minor;if(!Number.isSafeInteger(shipping)||shipping<0||shipping>100000)throw Object.assign(new Error('Shipping setup is not complete.'),{status:503});
 const store=db();
 const profile=await store.from('profiles').select('id').eq('auth_user_id',user.id).single();
 if(profile.error)throw Object.assign(new Error('Complete your account profile first.'),{status:400});
 try{const v=await availableSelection(store,profile.data.id,b);
   if((b.displayed_price_minor!=null&&b.displayed_price_minor!==v.price_minor)||(b.displayed_shipping_minor!=null&&b.displayed_shipping_minor!==shipping))
     throw Object.assign(new Error('The shirt or shipping price has changed. Refresh checkout to review the new total.'),{status:409});
 }
 catch(error){if(error.stockState)return res.status(error.status).json({error:error.message,stock_state:error.stockState});throw error;}
 if(b.replaces!=null&&!validUuid(b.replaces))throw Object.assign(new Error('Invalid replacement order.'),{status:400});
 const order=await store.rpc(b.replaces?'prepare_replacement_order':'prepare_order',{...(b.replaces?{p_replaces:b.replaces}:{}),p_auth_user:user.id,p_revision:b.revision_id,p_variant:b.variant_id,p_quantity:b.quantity,p_shipping_minor:shipping,p_referral:typeof b.referral==='string'&&/^[a-f0-9]{32}$/.test(b.referral)?b.referral:null,p_key:b.request_key,p_gift:typeof b.gift==='string'&&/^[a-f0-9]{32}$/.test(b.gift)?b.gift:null,p_use_credit:b.use_credit===true});if(order.error)throw Object.assign(new Error('That design or product is unavailable. Please review your selection.'),{status:400});
 const o=order.data;
 if(o.existing_replacement)throw Object.assign(new Error('The updated checkout already has an order. Open it to check or complete payment.'),{status:409,checkout_state:'finished',order_id:o.id});
 if(o.payment_status!=='pending')throw Object.assign(new Error(o.payment_status==='failed'&&o.fulfillment_status==='unfulfilled'?'This payment attempt has ended. Open your order to continue payment or cancel it.':'This checkout has already finished. Check your orders.'),{status:409,checkout_state:'finished',order_id:o.id});
 if((b.displayed_price_minor!=null&&o.subtotal_minor!==b.displayed_price_minor*b.quantity)||(b.displayed_shipping_minor!=null&&o.shipping_minor!==b.displayed_shipping_minor)){
   throw Object.assign(new Error('This order was reserved at a different price. Open it to review the saved total.'),{status:409,checkout_state:'finished',order_id:o.id});
 }
 const session=await checkoutSession({store,payments:stripe(),user,body:b,order:o,returnOrigin});
 await linkMeasuredCheckout(store,o.id,b.analytics_session);
 res.status(200).json({url:session.url,order_id:o.id});
 }catch(e){if(e.checkout_state)return res.status(e.status).json({error:e.message,checkout_state:e.checkout_state,...(e.order_id?{order_id:e.order_id}:{})});respondError(res,e);}}
