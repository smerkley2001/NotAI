import {requestFields} from '../lib/request-input.js';
import {customerText} from '../src/customer-text.js';
import {db,authenticated,executionGate,noStore,respondError,validUuid} from '../lib/server.js';
import {owner} from '../lib/shop.js';
import {growthEnabled,measuredValues,allowGrowthRequest,scanDigest,sources} from '../lib/growth-measurement.js';
import {cleanShowcase,photoReceipt,reviewedPhoto} from '../lib/growth-showcase.js';
const problem=(message,status=400)=>Object.assign(Error(message),{status});
const safeFields='id,order_id,display_name,story,state,submitted_at,reviewed_at,review_note,version,consent_at';
async function profile(store,req){
 const user=await authenticated(req);
 const {data,error}=await store.from('profiles').select('id').eq('auth_user_id',user.id).is('archived_at',null).maybeSingle();
 if(error||!data)throw problem('Complete your account profile first.',403);return data.id;
}
const submissions={
  'submit-story':['order_id','consent','display_name','story','photo'],
  'withdraw-story':['id','version'],
  moderate:['id','version','state','note','photo_review'],
  protections:['action','cents','expected','id','decision','note'],
  scan:['session_id','token'],
  event:['session_id','first_session_id','event','device','source','campaign','style','color','size','occasion','idea_key']
};
function bodyOf(req){
  const action=req.query.action;
  return requestFields(req,submissions[action],{ignoreExtra:action==='event'});
}
function date(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;}
function page(req){
 const n=req.query.page;
 if(n===undefined)return 1;
 if(typeof n!=='string'||!/^\d{1,5}$/.test(n)||Number(n)<1||Number(n)>10000)throw problem('Choose a valid page.');
 return Number(n);
}
function result(r){if(r.error)throw r.error;return r.data;}
export default async function handler(req,res){
 noStore(res);const action=req.query?.action;
 if(req.method==='GET'&&action==='status')return res.status(200).json({enabled:growthEnabled()});
 if(action!=='protections'&&!growthEnabled())return res.status(503).json({error:'This feature is not enabled yet.'});
 try{
  const store=db();
  if(action==='protections'&&['GET','POST'].includes(req.method)){
    executionGate();
    const admin=await owner(req);
    let change=null;
    if(req.method==='POST'){
      const b=bodyOf(req);
      if(b.action==='limit'&&[b.cents,b.expected].every(v=>Number.isInteger(v)&&v>=0&&v<=100000)){
        change={action:'limit',cents:b.cents,expected:b.expected};
      }else if(b.action==='review'&&validUuid(b.id)&&['approved','declined'].includes(b.decision)&&
          typeof b.note==='string'&&b.note.trim()&&b.note.length<=300){
        change={action:'review',id:b.id,decision:b.decision,note:customerText('decision',b.note)};
      }else throw problem('Check the amount or review details.');
    }
    const outcome=await store.rpc('shop_protections',{p_owner:admin.id,p_page:page(req),p_change:change});
    if(outcome.error?.code==='40001')throw problem('This limit or credit changed. Refresh activity before trying again.',409);
    if(outcome.error)throw problem('Shop safeguards are temporarily unavailable.',503);
    return res.status(200).json(outcome.data);
  }
  if(req.method==='POST'&&['event','scan'].includes(action)){
   const b=bodyOf(req);if(JSON.stringify(b).length>1200)throw problem('Request too large.',413);
   if(!await allowGrowthRequest(store,req))return res.status(204).end();
   if(action==='event'){
    result(await store.from('growth_events').upsert(await measuredValues(b,store),{onConflict:'session_id,event',ignoreDuplicates:true}));
   }else{
    if(!validUuid(b.session_id)||typeof b.token!=='string'||!/^[a-f0-9]{32}$/.test(b.token))throw problem('Invalid scan.');
    // Never store the public QR token or a reusable identifier for individual scanners.
    const shirt=result(await store.from('shirts').select('id,user_id,wearer_id,qr_state').eq('qr_token',b.token).eq('qr_state','active').maybeSingle());
    if(shirt){const day=new Date().toISOString().slice(0,10);result(await store.from('growth_scan_days').upsert({shirt_id:shirt.id,wearer_id:shirt.wearer_id||shirt.user_id,scan_day:day,session_digest:scanDigest(process.env.CRON_SECRET,shirt.id,day,b.session_id)},{onConflict:'shirt_id,wearer_id,scan_day,session_digest',ignoreDuplicates:true}));}
   }
   return res.status(204).end();
  }
  if(req.method==='GET'&&action==='public-stories'){
   const p=page(req),r=await store.from('growth_public_showcase').select('id,display_name,story,reviewed_at',{count:'exact'}).order('reviewed_at',{ascending:false}).order('id').range((p-1)*12,p*12-1);
   return res.status(200).json({items:result(r),count:r.count||0,page:p});
  }
  if(req.method==='GET'&&action==='photo'){
   if(!validUuid(req.query.id))throw problem('Photo unavailable.',404);
   let photo;
   if(req.headers.authorization){
    let admin,customer;
    try{admin=await owner(req);}catch{customer=await profile(store,req);}
    let q=store.from('customer_showcase').select('id,version,photo_png').eq('id',req.query.id);
    if(!admin)q=q.eq('profile_id',customer);
    const row=result(await q.maybeSingle());
    photo=row?.photo_png;
    if(admin&&photo&&req.query.version!==undefined){
     if(String(row.version)!==req.query.version)throw problem('This submission changed. Refresh before inspecting it.',409);
     res.setHeader('X-Photo-Review',photoReceipt(admin.id,row));
    }
   }else photo=result(await store.rpc('growth_showcase_photo',{p_id:req.query.id}));
   if(!photo)throw problem('Photo unavailable.',404);
   res.setHeader('Content-Type','image/png');res.setHeader('X-Content-Type-Options','nosniff');return res.status(200).send(Buffer.from(photo,'base64'));
  }
  if(req.method==='GET'&&action==='impact'){
   const who=await profile(store,req);return res.status(200).json(result(await store.rpc('growth_impact',{p_profile:who})));
  }
  if(req.method==='GET'&&action==='my-story'){
   const who=await profile(store,req);if(!validUuid(req.query.order))throw problem('Choose an order.');
   const o=result(await store.from('orders').select('id,payment_status,fulfillment_status').eq('id',req.query.order).eq('user_id',who).maybeSingle());
   if(!o)throw problem('Order unavailable.',404);
   const item=result(await store.from('customer_showcase').select(safeFields).eq('order_id',o.id).eq('profile_id',who).maybeSingle());
   return res.status(200).json({eligible:o.fulfillment_status==='delivered'&&['paid','partially_refunded'].includes(o.payment_status),item});
  }
  if(req.method==='POST'&&['submit-story','withdraw-story'].includes(action)){
   executionGate();const who=await profile(store,req),b=bodyOf(req);
   if(action==='withdraw-story'){
    if(!validUuid(b.id)||!Number.isSafeInteger(b.version)||b.version<1||b.version>=2147483647)throw problem('Invalid story.');
    const row=result(await store.from('customer_showcase').update({state:'withdrawn',photo_png:null,story:'',display_name:'',consent_at:null,version:b.version+1}).eq('id',b.id).eq('profile_id',who).eq('version',b.version).select(safeFields).maybeSingle());
    if(!row)throw problem('This submission changed. Refresh and try again.',409);return res.status(200).json({item:row});
   }
   if(JSON.stringify(b).length>810000)throw problem('Photo too large.',413);
   const values=cleanShowcase(b);
   const o=result(await store.from('orders').select('id').eq('id',values.order_id).eq('user_id',who).eq('fulfillment_status','delivered').in('payment_status',['paid','partially_refunded']).maybeSingle());
   if(!o)throw problem('Only your delivered, paid orders are eligible.',403);
   const old=result(await store.from('customer_showcase').select('id,state,version').eq('order_id',o.id).eq('profile_id',who).maybeSingle());
   let row;
   if(old){
    if(!['rejected','withdrawn'].includes(old.state))throw problem('Withdraw your existing submission before replacing it.',409);
    row=result(await store.from('customer_showcase').update({...values,state:'pending',submitted_at:new Date().toISOString(),reviewed_at:null,reviewed_by:null,review_note:'',version:old.version+1}).eq('id',old.id).eq('profile_id',who).eq('version',old.version).select(safeFields).maybeSingle());
   }else{
    const saved=await store.from('customer_showcase').insert({...values,profile_id:who}).select(safeFields).single();
    if(saved.error?.code==='23505')throw problem('A submission already exists. Refresh to see it.',409);
    row=result(saved);
   }
   if(!row)throw problem('The submission changed. Refresh and try again.',409);
   return res.status(200).json({item:row});
  }
  if(req.method==='GET'&&action==='report'){
   await owner(req);const {from,to,device,source}=req.query;
   if(!date(from)||!date(to)||new Date(to)-new Date(from)<0||new Date(to)-new Date(from)>89*86400000||device&&!['mobile','desktop'].includes(device)||source&&!sources.includes(source))throw problem('Choose a valid reporting period of up to 90 days.');
   return res.status(200).json(result(await store.rpc('growth_report',{p_from:from,p_to:to,p_device:device||null,p_source:source||null})));
  }
  if(req.method==='GET'&&action==='moderation'){
   await owner(req);const p=page(req),state=req.query.state||'pending';
   if(!['all','pending','published','rejected','withdrawn'].includes(state))throw problem('Invalid status.');
   let q=store.from('customer_showcase').select(safeFields,{count:'exact'});
   if(state!=='all')q=q.eq('state',state);
   const r=await q.order('submitted_at',{ascending:false}).order('id').range((p-1)*25,p*25-1);
   return res.status(200).json({items:result(r),count:r.count||0,page:p});
  }
  if(req.method==='POST'&&action==='moderate'){
   executionGate();const admin=await owner(req),b=bodyOf(req);
   if(!validUuid(b.id)||!Number.isSafeInteger(b.version)||b.version<1||b.version>=2147483647||!['published','rejected'].includes(b.state)||typeof b.note!=='string'||b.note.length>300)throw problem('Invalid moderation action.');
   const prior=result(await store.from('customer_showcase').select('id,order_id,profile_id,state,version,consent_at').eq('id',b.id).eq('version',b.version).maybeSingle());
   if(!prior||!['pending','published'].includes(prior.state)||prior.state==='published'&&b.state==='published')throw problem('The submission changed. Refresh to continue.',409);
   if(b.state==='published'){
    if(!prior.consent_at||!reviewedPhoto(admin.id,prior,b.photo_review))throw problem('Inspect the current photo and confirm consent before publishing.',409);
    const eligible=result(await store.from('orders').select('id').eq('id',prior.order_id).eq('user_id',prior.profile_id).eq('fulfillment_status','delivered').in('payment_status',['paid','partially_refunded']).maybeSingle());
    const active=result(await store.from('profiles').select('id').eq('id',prior.profile_id).is('archived_at',null).maybeSingle());
    if(!eligible||!active)throw problem('This customer or order is no longer eligible.',409);
   }
   const item=result(await store.from('customer_showcase').update({state:b.state,review_note:customerText('review',b.note),reviewed_at:new Date().toISOString(),reviewed_by:admin.id,version:b.version+1}).eq('id',b.id).eq('version',b.version).eq('state',prior.state).select(safeFields).maybeSingle());
   if(!item)throw problem('The submission changed. Refresh to continue.',409);return res.status(200).json({item});
  }
  return res.status(405).end();
 }catch(e){return respondError(res,e);}
}
