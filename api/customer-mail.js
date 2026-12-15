import {requestFields} from '../lib/request-input.js';
import {db,authenticated,executionGate,noStore,respondError,validUuid} from '../lib/server.js';
import {owner} from '../lib/shop.js';
import {growthEnabled,allowGrowthRequest} from '../lib/growth-measurement.js';
import {customerEmailEnabled,tryCustomerEmails} from '../lib/customer-email.js';
function deliveryStatus(){
 const sending=customerEmailEnabled();
 return {sending,optional:sending&&!!process.env.NOTAI_MAILING_ADDRESS?.trim()};
}
const problem=(message,status=400)=>Object.assign(Error(message),{status});
async function profile(store,req){const user=await authenticated(req);const r=await store.from('profiles').select('id').eq('auth_user_id',user.id).is('archived_at',null).maybeSingle();if(r.error||!r.data)throw problem('Complete your profile first.',403);return r.data.id;}
function body(req,keys){const b=requestFields(req,keys);if(JSON.stringify(b).length>600)throw problem('Invalid request.');return b;}
export default async function handler(req,res){
 noStore(res);const action=req.query?.action;
 if(req.method==='GET'&&action==='status')return res.status(200).json({enabled:growthEnabled(),...deliveryStatus()});
 try{
  if(action==='unsubscribe'&&req.method==='POST'){
   // Existing recipients can unsubscribe even when future sending is disabled.
   executionGate();const b=body(req,['token']);if(!validUuid(b.token))throw problem('Invalid unsubscribe link.');
   const store=db();if(!await allowGrowthRequest(store,req))throw problem('Please try again in a moment.',429);
   const r=await store.from('customer_email_preferences').update({checkout_reminders:false,story_invitations:false,updated_at:new Date().toISOString()}).eq('unsubscribe_token',b.token);if(r.error)throw r.error;
   return res.status(200).json({ok:true});
  }
  if(!growthEnabled())throw problem('Email preferences are not enabled yet.',503);
  const store=db();
  if(req.method==='GET'&&action==='owner-status'){await owner(req);const r=await store.rpc('customer_email_summary');if(r.error)throw r.error;return res.status(200).json({...deliveryStatus(),items:r.data});}
  if(req.method==='POST'&&action==='process-due'){executionGate();await owner(req);if(body(req,['confirmed']).confirmed!==true)throw problem('Confirm before sending.');return res.status(200).json(await tryCustomerEmails(store));}
  if(action==='preferences'){
   const who=await profile(store,req);
   if(req.method==='GET'){const r=await store.from('customer_email_preferences').select('checkout_reminders,story_invitations').eq('profile_id',who).maybeSingle();if(r.error)throw r.error;return res.status(200).json(r.data||{checkout_reminders:false,story_invitations:false});}
   if(req.method==='POST'){
    executionGate();const b=body(req,['checkout_reminders','story_invitations']);if(typeof b.checkout_reminders!=='boolean'||typeof b.story_invitations!=='boolean')throw problem('Choose email preferences.');
    const values={profile_id:who,checkout_reminders:b.checkout_reminders,story_invitations:b.story_invitations,updated_at:new Date().toISOString()};
    const r=await store.from('customer_email_preferences').upsert(values,{onConflict:'profile_id'}).select('checkout_reminders,story_invitations').single();if(r.error)throw r.error;return res.status(200).json(r.data);
   }
  }
  return res.status(405).end();
 }catch(e){return respondError(res,e);}
}
