import {setupSignin} from './email-signin.js';
import {rememberMeasurement,resumeMeasurement,clearMeasurementSession} from './growth-client.js';
import {mountEmailPreferences} from './customer-email-ui.js';
import {giftPath} from './profile.js';
import {tabRead,tabRemove} from './tab-storage.js';
import {garmentChoice} from './garment-choice.js';
import {draftStorageKey,bindShirt,shirtState,resumeShirt,scopeShirt} from './shirt-continuation.js';
import {demoActive,demoEntry,readDrafts,storeDrafts,stopDemo} from './guest.js';
import {validateDesign,validateName} from './design-model.js';
import {createClient} from '@supabase/supabase-js';
import {SUPABASE_URL,SUPABASE_KEY} from './config.js';
import {validateProfile,validatePassword,safeNext} from './profile.js';
const page=document.body.dataset.page;
const writesEnabled=__NOTAI_ACCOUNT_WRITES__;
const client=createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{flowType:'implicit',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
const status=$('status');
let user=null,profile=null;
let recovery=false;
const initialHash=new URLSearchParams(location.hash.slice(1));
const recoveryLink=initialHash.get('type')==='recovery';
const next=safeNext(new URLSearchParams(location.search).get('next'));
const giftDestination=giftPath(next);
const purchaseContinuation=()=>shirtState(null,true)?.draft?.review===true;
const signupReview=page==='signup'&&!giftDestination&&purchaseContinuation();
if(page==='signin'&&!giftDestination&&purchaseContinuation()){
 const a=document.querySelector('a[href="/signup.html"]');if(a)a.href='/signup.html?next='+encodeURIComponent(next);
 $('purchase-account-note').hidden=false;
 document.querySelector('.form-intro').hidden=true;
}
if(signupReview){
 $('quick-profile-note').hidden=false;
 document.querySelector('.form-intro').textContent='Your design is ready. Confirm your email to continue to your shirt.';
 document.querySelector('.form-footer a').href='/signin.html?next='+encodeURIComponent(next);
}
if(giftDestination){
 for(const link of document.querySelectorAll('a[href="/signup.html"],a[href="/signin.html"]'))
   link.search=new URLSearchParams({next:giftDestination}).toString();
}
const redirect=path=>new URL(path,location.origin).href;
function message(text,error=false){status.textContent=text;status.className=error?'message error':'message';status.focus();}
function routeLogin(){location.replace('/signin.html?next='+encodeURIComponent(giftDestination||'/account.html'));}
function errorText(error){
 if(error?.code==='23505') return 'That handle is already in use. Please choose another.';
 if(error?.code==='42501') return 'Your profile could not be saved. Please sign in again or try later.';
 if(error?.status===429) return 'Too many attempts. Please wait a few minutes and try again.';
 return error?.message||'Something went wrong. Please try again.';
}
function bind(id,handler){const form=$(id);if(!form)return;form.addEventListener('submit',async e=>{
 e.preventDefault();if(!writesEnabled){message('This preview is for reviewing the pages. Account changes are disabled.');return;}const button=form.querySelector('[type=submit]');const label=button.textContent;
 button.disabled=true;button.textContent='Please wait…';status.textContent='';
 try{await handler(new FormData(form));}catch(error){message(errorText(error),true);}
 finally{button.disabled=false;button.textContent=label;}
});}
async function currentUser(){const {data,error}=await client.auth.getUser();if(error||!data.user||data.user.is_anonymous)return null;return data.user;}
async function loadProfile(){
 const {data,error}=await client.from('profiles').select('id,full_name,handle,network_visibility,archived_at').eq('auth_user_id',user.id).maybeSingle();
 if(error)throw error;profile=data;
 if(data?.archived_at)throw new Error('This account is archived. Contact support to restore access.');
 $('full-name').value=data?.full_name||user.user_metadata?.full_name||'';
 $('handle').value=data?.handle||'';
 $('visibility').checked=data?.network_visibility==='public';
 $('email').textContent=user.email||'Email unavailable';
 $('greeting').textContent=data?.full_name?`Hello, ${data.full_name}.`:'Make yourself at home.';
 $('profile-form').hidden=false;
 $('account-content').hidden=false;
 if(!data){const details=$('optional-network');if(details)details.open=false;$('profile-form').querySelector('[type=submit]').textContent='Save profile';message(giftDestination||giftPath(user.user_metadata?.gift_return)?'Finish your profile to choose a shirt for your gift.':'Your name is all we need. You can add your public handle and network preferences later.');}else {$('optional-network').open=true;}
}
bind('signup-form',async f=>{
 const password=validatePassword(f.get('password'),f.get('confirm'));
 const name=validateProfile({full_name:f.get('name'),handle:'',network_visibility:'private'}).full_name;
 const continuation=shirtState(null,true,giftDestination);
 const quick=signupReview&&f.has('quick-profile');
 const {data,error}=await client.auth.signUp({email:String(f.get('email')).trim(),password,options:{data:{full_name:name,...(quick?{notai_quick_profile:true}:{}),...(giftDestination?{gift_return:giftDestination}:{}),...(continuation?{notai_resume:continuation}:{})},emailRedirectTo:redirect('/account.html')}});
 if(error)throw error;
 if(data.user?.identities?.length){
   scopeShirt(continuation,data.user.id,giftDestination);
   if(signupReview)await rememberMeasurement(data.user.id);
 }
 if(data.session){location.assign('/account.html');return;}
 $('signup-form').reset();message('Check your inbox for a confirmation link. If you already have an account, sign in or reset your password.');
});
if(page==='signin')setupSignin({client,bind,message,currentUser,purchase:!giftDestination&&purchaseContinuation(),continueSignin});
async function continueSignin(signedIn){
 await resumeMeasurement(signedIn);
 const state=shirtState(signedIn?.id,true,giftDestination);
 await bindShirt(client,signedIn,state,giftDestination);
 if(giftDestination&&state?.draft){
   try{if(await resumeShirt(client))tabRemove(draftStorageKey(giftDestination));}catch(e){if(e.code!=='42501')throw e;}
 }
 if(state?.draft&&['/index.html','/','/account.html'].includes(next)){
   try{location.assign(await resumeShirt(client)||next);}
   catch(e){if(e.code!=='42501')throw e;location.assign('/account.html');}
 }else location.assign(next);
}
bind('forgot-form',async f=>{
 const {error}=await client.auth.resetPasswordForEmail(String(f.get('email')).trim(),{redirectTo:redirect('/reset-password.html')});
 if(error)throw error;message('If an account exists for that email, you’ll receive a password reset link.');
});
bind('resend-form',async f=>{
 const {error}=await client.auth.resend({type:'signup',email:String(f.get('email')).trim(),options:{emailRedirectTo:redirect('/account.html')}});
 if(error)throw error;message('If confirmation is needed, a new link has been requested. Check your inbox.');
});
bind('profile-form',async f=>{
 user=await currentUser();if(!user){routeLogin();return;}
 const fields=validateProfile({full_name:f.get('name'),handle:f.get('handle'),network_visibility:f.has('visibility')?'public':'private'});
 const firstProfile=!profile;
 let result;
 if(profile)result=await client.from('profiles').update(fields).eq('id',profile.id).eq('auth_user_id',user.id).select('id').single();
 else result=await client.from('profiles').insert({...fields,auth_user_id:user.id}).select('id').single();
 if(result.error)throw result.error;
 await loadProfile();
 if(firstProfile){
   const gift=giftDestination||giftPath(user.user_metadata?.gift_return);
   if(gift){
      const key=draftStorageKey(gift);
      let draft;
      try{draft=JSON.parse(tabRead(key));}catch{}
      if(draft?.account_id===user.id){location.assign('/index.html?gift='+gift.slice(6));return;}
      if(await resumeShirt(client))tabRemove(key);
      location.assign(gift);return;
    }
 }
 if(firstProfile&&tabRead('notai-private-shirt-handoff')){location.assign('/wearer.html');return;}
 if(firstProfile){
   let draft;try{draft=JSON.parse(sessionStorage.getItem('notai-unsaved-design'));}catch{}
   if(draft?.review===true&&draft.account_id===user.id){location.assign('/index.html');return;}
   await bindShirt(client,user,shirtState(user.id,true));
   const destination=await resumeShirt(client);
   if(destination){location.assign(destination);return;}
 }
 if(firstProfile&&profile)mountEmailPreferences($('account-content'),client,writesEnabled).catch(()=>{});
 message('Your profile is saved.');
});
bind('password-form',async f=>{
 const password=validatePassword(f.get('password'),f.get('confirm'));
 user=await currentUser();if(!user)throw new Error('This session has expired. Request a new password reset link.');
 if(page==='reset'&&!recovery)throw new Error('Open the password reset link from your email first.');
 if(page==='account'){
  const {error}=await client.auth.signInWithPassword({email:user.email,password:f.get('current-password')});
  if(error)throw new Error('Your current password is incorrect.');
 }
 const {error}=await client.auth.updateUser({password});if(error)throw error;
 $('password-form').reset();
 const {error:logoutError}=await client.auth.signOut({scope:'global'});
 if(logoutError){message('Password updated. Please sign out and sign in again.');return;}
 recovery=false;message('Password updated. Sign in again with your new password.');
 $('password-form').hidden=true;$('signin-again').hidden=false;
 if(page==='account')location.assign('/signin.html');
});
$('signout')?.addEventListener('click',async()=>{
 const {error}=await client.auth.signOut();if(error){message(errorText(error),true);return;}
 location.replace('/signin.html');
});
client.auth.onAuthStateChange((event,session)=>{
 if(event==='SIGNED_OUT')clearMeasurementSession();
 if(event==='PASSWORD_RECOVERY') {recovery=true;if(page==='reset'){$('password-form').hidden=false;status.textContent='Choose a new password.';}}
 if(page==='account'&&(event==='SIGNED_OUT'||user&&session?.user&&session.user.id!==user.id)){
   $('account-content').hidden=true;
   $('email-preferences')?.remove();
 }
 // No awaited Supabase calls inside this callback (avoids auth lock deadlocks).
});
async function initialize(){
 demoEntry();if(page==='account'&&demoActive()){location.replace('/try.html?tab=account');return;}
 if(['signup','signin'].includes(page))stopDemo();

 if(!writesEnabled)message('This preview is for reviewing the pages. Account changes are disabled.');
 if(initialHash.get('error')){message('This email link is invalid or has expired. Request a new link.',true);history.replaceState(null,'',location.pathname);return;}
 const {data}=await client.auth.getSession();
 user=await currentUser();
 if(page==='account'){
  if(!user){routeLogin();return;}
  await resumeMeasurement(user);
  await loadProfile();
  if(writesEnabled){
    // Only a verified user who explicitly requested quick setup can create their own private profile.
    // This uses the existing profile insert policy and never overwrites an existing profile.
    if(!profile&&!giftDestination&&user.email_confirmed_at&&user.user_metadata?.notai_quick_profile===true&&!giftPath(user.user_metadata?.gift_return)){
      try{
        const fields=validateProfile({full_name:user.user_metadata.full_name,handle:'',network_visibility:'private'});
        const created=await client.from('profiles').insert({...fields,auth_user_id:user.id}).select('id').single();
        if(created.error&&created.error.code!=='23505')throw created.error;
        await loadProfile();
        if(profile){await bindShirt(client,user,shirtState(user.id,true));const dest=await resumeShirt(client);if(dest){location.assign(dest);return;}}
      }catch{message('Your email is confirmed. Continue by saving your name below.');}
    }
    const invitation=giftDestination||(!profile&&giftPath(user.user_metadata?.gift_return));
    await bindShirt(client,user,shirtState(user.id,!profile,invitation),invitation);
    if(profile){
      const destination=await resumeShirt(client);
      if(destination){
        const link=document.createElement('a');link.href=destination;link.className='secondary';
        link.textContent='Continue my shirt';$('account-content').prepend(link);
      }
    }
  }
  importPanel();
  if(profile)mountEmailPreferences($('account-content'),client,writesEnabled).catch(()=>{});
 }
 if(page==='reset'){
  recovery=recovery||Boolean(recoveryLink&&data.session&&user);
  $('password-form').hidden=!recovery;
  if(!recovery)message('Open the password reset link from your email, or request a new one below.');
 }
 if(user&&['signin','signup'].includes(page))location.replace(page==='signin'?safeNext(new URLSearchParams(location.search).get('next')):'/account.html');
 if(location.hash)history.replaceState(null,'',location.pathname+location.search);
}
initialize().catch(error=>message(errorText(error),true));

function importPanel(){const drafts=readDrafts();if(!drafts.designs.length&&!drafts.profile.full_name)return;const section=document.createElement('section');section.className='card';const title=document.createElement('h2');title.textContent='Keep your browser drafts';const p=document.createElement('p');p.textContent='Import your latest unarchived designs into this account. Browser drafts stay here until you clear them. Sample orders, credits and network data are never imported.';const label=document.createElement('label');const check=document.createElement('input');check.type='checkbox';label.append(check,document.createTextNode(' Also apply my browser profile preferences (replaces current preferences)'));const b=document.createElement('button');b.textContent='Import browser drafts';section.append(title,p,label,b);document.getElementById('account-content').prepend(section);b.onclick=async()=>{b.disabled=true;try{if(!writesEnabled)throw new Error('Account changes are disabled in this preview.');const data=readDrafts();if(check.checked&&data.profile.full_name){const fields=validateProfile(data.profile);const result=profile?await client.from('profiles').update(fields).eq('id',profile.id).eq('auth_user_id',user.id):await client.from('profiles').insert({...fields,auth_user_id:user.id});if(result.error)throw result.error;await loadProfile();}if(!profile)throw new Error('Save your account profile first, then import your drafts.');data.imports[user.id] ||= {};storeDrafts(data);let count=0;for(const d of data.designs.filter(x=>!x.archived)){const fingerprint=JSON.stringify({name:d.name,design:{...validateDesign(d.versions.at(-1)),...garmentChoice(d.versions.at(-1))}});if(data.imports[user.id][d.id]===fingerprint)continue;const r=await client.rpc('save_design',{p_design_id:null,p_expected_revision:0,p_name:validateName(d.name),p_design:{...validateDesign(d.versions.at(-1)),...garmentChoice(d.versions.at(-1))}});if(r.error)throw r.error;data.imports[user.id][d.id]=fingerprint;storeDrafts(data);count++;}message(count+' designs imported. Find them in My designs.');}catch(e){message(errorText(e),true);}finally{b.disabled=false;}};}
