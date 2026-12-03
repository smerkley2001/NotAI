import {occasionOrderingOpen} from '../src/occasion-ordering.js';
import {requireStock,stockFields} from '../lib/shirt-stock.js';
import {checkoutSession} from '../lib/checkout-session.js';
import {validatePrintableDesign} from '../lib/print-renderer.js';
import {settings,readiness,orderAccess} from '../lib/shop.js';
import {db,gate,stripe,authenticated,respondError,noStore,validUuid,checkoutOrigin} from '../lib/server.js';
export default async function handler(req,res){noStore(res);if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}try{
 gate();const returnOrigin=checkoutOrigin();const user=await authenticated(req);const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
 if(!b||!validUuid(b.revision_id)||!validUuid(b.variant_id)||!validUuid(b.request_key)||!Number.isInteger(b.quantity)||b.quantity<1||b.quantity>10||b.proof_confirmed!==true)throw Object.assign(new Error('Review your design, size, and quantity first.'),{status:400});
 const shop=await settings();if(await orderAccess(req,shop,readiness(),user)==='closed')throw Object.assign(new Error('Ordering is not open yet.'),{status:503});const shipping=shop.shipping_minor;if(!Number.isSafeInteger(shipping)||shipping<0||shipping>100000)throw Object.assign(new Error('Shipping setup is not complete.'),{status:503});
 const store=db();
 const profile=await store.from('profiles').select('id').eq('auth_user_id',user.id).single();
 if(profile.error)throw Object.assign(new Error('Complete your account profile first.'),{status:400});
 const saved=await store.from('design_revisions').select('line1,line2,font_key,icon_key,accent_color,shirt_color,occasion').eq('id',b.revision_id).eq('user_id',profile.data.id).single();
 if(saved.error)throw Object.assign(new Error('Choose your own saved design first.'),{status:400});
 validatePrintableDesign(saved.data);
 if(saved.data.occasion){
   const lookup=await store.from('occasions').select('status,name,order_from,order_to,garment_colors').eq('id',saved.data.occasion.id).maybeSingle();
   if(lookup.error)throw Object.assign(new Error('We could not check this occasion. Please try again.'),{status:503});
   const occasion=lookup.data;
   if(!occasionOrderingOpen(occasion))
     throw Object.assign(new Error('Ordering is closed for this occasion. Your design is saved.'),{status:422});
   if(!occasion.garment_colors.includes(saved.data.shirt_color))throw Object.assign(new Error('This garment color is unavailable for this occasion. Review another color before ordering.'),{status:422});
 }
 const variant=await store.from('product_variants').select(stockFields).eq('id',b.variant_id).eq('active',true).maybeSingle();
 if(variant.error)throw Object.assign(new Error('We could not load your shirt selection. Please try again.'),{status:503});
 if(!variant.data||variant.data.color_key!==saved.data.shirt_color)throw Object.assign(new Error('This size and color are no longer offered for your saved design. Return to the size choices to select another.'),{status:422});
 try{await requireStock(variant.data,{gift:!!b.gift});}
 catch(error){if(error.stockState)return res.status(error.status).json({error:error.message,stock_state:error.stockState});throw error;}
 const order=await store.rpc('prepare_order',{p_auth_user:user.id,p_revision:b.revision_id,p_variant:b.variant_id,p_quantity:b.quantity,p_shipping_minor:shipping,p_referral:typeof b.referral==='string'&&/^[a-f0-9]{32}$/.test(b.referral)?b.referral:null,p_key:b.request_key,p_gift:typeof b.gift==='string'&&/^[a-f0-9]{32}$/.test(b.gift)?b.gift:null,p_use_credit:b.use_credit===true});if(order.error)throw Object.assign(new Error('That design or product is unavailable. Please review your selection.'),{status:400});
 const o=order.data;if(o.payment_status!=='pending')throw Object.assign(new Error('This checkout has already finished. Check your orders.'),{status:409,checkout_state:'finished',order_id:o.id});
 const session=await checkoutSession({store,payments:stripe(),user,body:b,order:o,returnOrigin});
 res.status(200).json({url:session.url,order_id:o.id});
 }catch(e){if(e.checkout_state)return res.status(e.status).json({error:e.message,checkout_state:e.checkout_state,...(e.order_id?{order_id:e.order_id}:{})});respondError(res,e);}}
