import {createHash,createHmac} from 'node:crypto';
import {providerFailure} from './printful-errors.js';

export function issue(message,status=409){return Object.assign(new Error(message),{status,isPrintfulCheck:true});}
export const externalId=id=>id.replaceAll('-','');
const missingCost=()=>Object.assign(issue('Printful has not returned a complete USD cost yet.'),{code:'incomplete_cost'});
export function dollarsToCents(value){
  if(typeof value==='string'){
    const match=/^(\d{1,7})(?:\.(\d{1,2})0*)?$/.exec(value.trim());
    if(match)return Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
  }
  if(typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<10000000){
    const scaled=value*100,cents=Math.round(scaled);
    if(Math.abs(scaled-cents)<=4*Number.EPSILON*Math.max(1,scaled))return cents;
  }
  throw missingCost();
}
export function costs(value){
  if(!value?.currency)throw missingCost();
  if(value.currency!=='USD')throw issue('Printful quoted a different currency. Check the store currency before approving a USD charge.');
  const total=dollarsToCents(value.total);
  if(total<=0)throw missingCost();
  const breakdown={};
  for(const key of ['subtotal','discount','shipping','tax','vat','additional_fee','fulfillment_fee','digitization','retail_delivery_fee']){
    if(value[key]!=null&&value[key]!=='')breakdown[key]=dollarsToCents(value[key]);
  }
  return {total,breakdown};
}
export function printfulClient(env=process.env,request=fetch){
  if(env.VERCEL_ENV!=='production')throw issue('Printful submission is available only on the production store.',503);
  if(!env.PRINTFUL_TOKEN||!/^[1-9]\d*$/.test(env.PRINTFUL_STORE_ID||''))throw issue('The Printful store connection is unavailable.',503);
  const storeId=String(env.PRINTFUL_STORE_ID);
  async function call(method,path,body,{allowMissing=false}={}){
    let response,data;
    try{
      response=await request('https://api.printful.com'+path,{method,redirect:'error',signal:AbortSignal.timeout(9000),
        headers:{Authorization:'Bearer '+env.PRINTFUL_TOKEN,'X-PF-Store-Id':storeId,'Content-Type':'application/json'},
        ...(body?{body:JSON.stringify(body)}:{})});
    }catch(cause){
      const detail=cause?.name==='TimeoutError'?'The Printful request timed out.':'The connection to Printful failed.';
      throw Object.assign(issue(detail+' Refresh the order to check its status.',503),{printfulDiagnostic:providerFailure(method,path,null,null,detail)});
    }
    if(response.status===404&&allowMissing)return null;
    try{data=await response.json();}catch{data=null;}
    const v2=path.startsWith('/v2/');
    if(!response.ok||(v2?data?.data==null:!Number.isInteger(data?.code)||data.code<200||data.code>=300)){
      const message=response.status===400?'Printful could not accept the order details.':'Printful could not complete the request.';
      throw Object.assign(issue(message+' See the Printful error history for this order.',response.status===400?409:503),
        {printfulDiagnostic:providerFailure(method,path,response,data,message)});
    }
    return v2?data.data:data.result;
  }
  // Bind a pending price check to the same store and frozen order, across serverless requests.
  const signEstimate=(hash,id,expiry)=>createHmac('sha256',env.PRINTFUL_TOKEN)
    .update(['notai-price-check-v1',storeId,hash,id,expiry].join('|')).digest('hex');
  return {call,storeId,signEstimate};
}
export function recipientFrom(order){
  const shipping=order.shipping_address||{},address=shipping.address||{};
  const recipient={name:shipping.name,address1:address.line1,address2:address.line2||'',city:address.city,
    state_code:address.state||'',country_code:address.country,zip:address.postal_code};
  if(![recipient.name,recipient.address1,recipient.city,recipient.zip].every(v=>typeof v==='string'&&v.trim())||
     recipient.country_code!=='US'||!/^[a-z]{2}$/i.test(recipient.state_code)){
    throw issue('This order needs a complete US shipping name and address.');
  }
  return recipient;
}
// The archived 300 DPI canvas is 10 x 12 inches. Convert that physical size to each
// variant's Printful print area and center it horizontally, starting at the top.
export function placements(catalog,variant){
  const map=catalog.variant_printfiles?.find(v=>v.variant_id===variant)?.placements;
  const result={};
  for(const side of ['front','back']){
    const area=catalog.printfiles?.find(f=>f.printfile_id===map?.[side]);
    if(!area||![area.width,area.height,area.dpi].every(n=>Number.isSafeInteger(n)&&n>0))throw issue('Printful has no compatible print area for this shirt.');
    const width=10*area.dpi,height=12*area.dpi;
    if(width>area.width||height>area.height)throw issue('The saved artwork does not fit this Printful size.');
    result[side]={area_width:area.width,area_height:area.height,width,height,top:0,left:Math.floor((area.width-width)/2),limit_to_print_area:true};
  }
  return result;
}
export function orderFingerprint({order,recipient,units}){
  const canonical={order:order.id,total:order.total_minor,currency:order.currency,recipient,shipping:'STANDARD',
    units:units.map(u=>[u.id,u.variant,...['front','back'].map(side=>[u[side].sha256,u.positions[side]])])};
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
export const fileName=(unit,side)=>side+'-'+unit[side].sha256+'.png';
export function providerPayload(plan,links){
  return {external_id:externalId(plan.order.id),shipping:'STANDARD',recipient:plan.recipient,
    items:plan.units.map(unit=>({external_id:externalId(unit.id),variant_id:unit.variant,quantity:1,
      files:['front','back'].map(side=>({type:side,url:links.get(unit[side].storage_path),filename:fileName(unit,side),
        visible:false,position:unit.positions[side]}))}))};
}
export function verifyIdentity(remote,id,storeId){
  if(!remote||!Number.isSafeInteger(remote.id)||remote.id<=0||remote.external_id!==externalId(id)||String(remote.store)!==String(storeId))
    throw issue('The Printful order identity could not be verified.');
}
export function verifyDraft(remote,plan,expectedStatus='draft'){
  const normalize=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
  if(remote.status!==expectedStatus||remote.shipping!=='STANDARD'||remote.incomplete_items?.length||
     Object.entries(plan.recipient).some(([k,v])=>normalize(remote.recipient?.[k])!==normalize(v)))
    throw issue('The Printful order differs from the approved delivery details. Check it in Printful.');
  if(!Array.isArray(remote.items)||remote.items.length!==plan.units.length)throw issue('The Printful shirt count changed.');
  for(const unit of plan.units){
    const line=remote.items.find(i=>i.external_id===externalId(unit.id));
    if(!line||line.variant_id!==unit.variant||line.quantity!==1||line.discontinued||line.out_of_stock)throw issue('Check the size and stock of this Printful draft.');
    const art=(line.files||[]).filter(f=>f.type!=='preview');
    if(art.length!==2)throw issue('The draft does not contain exactly the approved front and back.');
    for(const side of ['front','back']){
      const f=art.find(entry=>entry.type===side||(side==='front'&&entry.type==='default'));
      if(!f||f.filename!==fileName(unit,side)||f.status!=='ok')throw issue('Printful is still checking the saved print files or the artwork differs. Review the draft again.');
      if(f.position&&Object.entries(unit.positions[side]).some(([key,value])=>key!=='limit_to_print_area'&&f.position[key]!==value))
        throw issue('The print position in the draft differs from the approved shirt.');
    }
  }
}
