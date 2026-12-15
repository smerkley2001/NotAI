import {templates} from '../src/collections.js';
import {inspiration} from '../src/inspiration-data.js';
import {createHmac} from 'node:crypto';
import {validUuid,executionGate} from './server.js';
import {shirtColors,garmentFor} from '../src/garments.js';
import {shirtSizes} from '../src/design-model.js';
export const events=['visit','design_started','personalized','reviewed','checkout_view','idea_used','ai_used'];
export const sources=['direct','qr','search','social','paid','other'];
export function growthEnabled(env=process.env){
 if(env.NOTAI_GROWTH_ENABLED!=='true'||!env.SUPABASE_SERVICE_ROLE_KEY||!env.CRON_SECRET)return false;
 if(env.VERCEL_ENV==='preview'){try{executionGate();}catch{return false;}}
 return true;
}
export function eventValues(body){
 if(!validUuid(body?.session_id)||!events.includes(body.event)||!['mobile','desktop'].includes(body.device)||!sources.includes(body.source))throw Object.assign(Error('Invalid measurement.'),{status:400});
 return {session_id:body.session_id,event:body.event,device:body.device,source:body.source,
  style:Number.isSafeInteger(body.style)?garmentFor(body.style)?.id??null:null,
  color:typeof body.color==='string'&&Object.hasOwn(shirtColors,body.color)?body.color:null,
  size:shirtSizes.includes(body.size)?body.size:null,occasion:body.occasion===true};
}
const fixedIdeas=new Set([
 ...templates.flatMap(page=>page.starters.map(i=>i.id)),...inspiration.map(i=>i.id),
 'starter-soccer','starter-family','starter-creative','starter-quiet'
]);
const builtins=new Set(templates.map(p=>p.slug));
export async function measuredValues(body,store){
 const row=eventValues(body);
 const code=body.campaign,idea=body.idea_key;
 // Unknown, private and free-form identifiers are discarded. Never store a
 // customer string, raw URL or referrer, even on a direct call to this API.
 if(row.event==='visit'&&typeof code==='string'&&code.length<=70&&/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.ad\d{1,3})?$/.test(code)){
   const [slug]=code.split('.');
   if(builtins.has(slug))row.campaign=code;
   else if(slug.length<=64){
     const result=await store.from('occasions').select('id').eq('slug',slug).eq('status','published').maybeSingle();
     if(!result.error&&result.data)row.campaign=code;
   }
 }else if(row.event==='idea_used'&&typeof idea==='string'&&idea.length<=94){
   if(fixedIdeas.has(idea))row.idea_key=idea;
   else{
     const match=/^c:([a-z0-9-]{1,64}):([1-9]\d{0,9}):([1-9]|1[0-2])$/.exec(idea);
     if(match){
       const [,slug,version,index]=match;
       const result=await store.from('occasions').select('version,starters').eq('slug',slug).eq('status','published').maybeSingle();
       if(!result.error&&String(result.data?.version)===version&&result.data.starters?.[Number(index)-1])row.idea_key=idea;
     }
   }
 }
 if(row.event==='visit'&&row.source==='paid'&&row.campaign&&validUuid(body.first_session_id)&&
    body.first_session_id.toLowerCase()!==row.session_id.toLowerCase())row.first_session_id=body.first_session_id;
 return row;
}
const digest=(secret,value)=>createHmac('sha256',secret).update(value).digest('hex');
export async function allowGrowthRequest(store,req,secret=process.env.CRON_SECRET){
 if(!secret||/bot|crawler|spider|preview|headless/i.test(String(req.headers['user-agent']||'')))return false;
 const origin=req.headers.origin;
 if(origin){let host;try{host=new URL(origin).host;}catch{return false;}if(host!==req.headers.host&&host!=='www.notaijusti.com'&&host!=='notaijusti.com')return false;}
 const bucket=Math.floor(Date.now()/900000);
 const address=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').slice(0,200);
 for(const [key,limit] of [[digest(secret,'growth-global:'+bucket),20000],[digest(secret,'growth-rate:'+bucket+':'+address),120]]){
  const result=await store.rpc('consume_growth_budget',{p_bucket:key,p_limit:limit});
  if(result.error||result.data!==true)return false;
 }
 return true;
}
export function scanDigest(secret,shirt,day,session){return digest(secret,'scan:'+shirt+':'+day+':'+session);}
export async function linkMeasuredCheckout(store,orderId,session){
 // This best-effort, bounded operation is never part of payment authorization.
 if(!growthEnabled()||!validUuid(orderId)||!validUuid(session))return;
 try{await store.from('growth_order_sessions').upsert({order_id:orderId,session_id:session},{onConflict:'order_id',ignoreDuplicates:true}).abortSignal(AbortSignal.timeout(600));}catch{}
}
