import {validUuid} from './server.js';
import {garmentFor,shirtColors} from '../src/garments.js';

const invalid=(message='Check the information you entered.')=>Object.assign(Error(message),{status:400});
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value));
const money=value=>Number.isSafeInteger(value)&&value>=0;
export const publicToken=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);

// Keep only the named fields on a fresh object. A few optional signals (analytics,
// sign-in hints) can be ignored without interrupting an otherwise valid request.
export function fields(value,names,{ignoreExtra=false}={}){
  if(!record(value)||(!ignoreExtra&&Object.keys(value).some(key=>!names.includes(key))))throw invalid();
  return Object.fromEntries(names.filter(key=>Object.hasOwn(value,key)).map(key=>[key,value[key]]));
}
export function requestFields(req,names,options){
  const type=req.headers?.['content-type'];
  if(type&&!/^application\/json(?:\s*;|$)/i.test(type))throw Object.assign(Error('Send this request as JSON.'),{status:415});
  let body;
  try{
    body=req.body;
    if(typeof body==='string')body=JSON.parse(body);
  }catch{throw invalid();}
  return fields(body,names,options);
}

export function checkoutInput(req){
  const b=requestFields(req,['revision_id','variant_id','request_key','quantity','proof_confirmed',
    'displayed_price_minor','displayed_shipping_minor','use_credit','gift','referral','replaces','analytics_session']);
  if(!validUuid(b.revision_id)||!validUuid(b.variant_id)||!validUuid(b.request_key)||
     !Number.isInteger(b.quantity)||b.quantity<1||b.quantity>10||b.proof_confirmed!==true||
     (Object.hasOwn(b,'use_credit')&&typeof b.use_credit!=='boolean')||
     (b.replaces!=null&&!validUuid(b.replaces))||(b.gift!=null&&!publicToken(b.gift))||
     (b.referral!=null&&!publicToken(b.referral))||
     ['displayed_price_minor','displayed_shipping_minor'].some(k=>Object.hasOwn(b,k)&&!money(b[k]))){
    throw invalid('Review your design, size, and quantity first.');
  }
  if(!validUuid(b.analytics_session))delete b.analytics_session;
  return b;
}

export function paymentInput(req){
  const b=requestFields(req,['order_id','action','price_quote']);
  if(!validUuid(b.order_id)||!['status','refresh','resume','cancel','replace'].includes(b.action))
    throw invalid('Choose an order and a payment action.');
  if(b.price_quote!=null){
    const amounts=['old_items','new_items','old_shipping','new_shipping'];
    const q=fields(b.price_quote,[...amounts,'currency']);
    if(b.action!=='replace'||amounts.some(k=>!money(q[k]))||typeof q.currency!=='string'||!/^[A-Z]{3}$/.test(q.currency))
      throw invalid('Review the current price and shipping before continuing.');
    b.price_quote=q;
  }
  return b;
}

export function stockInput(query){
  const b=fields(query,['product','color','variant']);
  if((b.color!==undefined&&(typeof b.color!=='string'||!Object.hasOwn(shirtColors,b.color)))||
     (b.product!==undefined&&(typeof b.product!=='string'||String(garmentFor(b.product)?.id)!==b.product||!/^\d+$/.test(b.product)))||
     (b.variant!==undefined&&!validUuid(b.variant)))throw invalid('Choose a supported shirt, color and size.');
  return b;
}
