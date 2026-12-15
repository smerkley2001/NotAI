import {validateProfile} from './profile.js';
import {bindShirt,shirtState} from './shirt-continuation.js';

const el=id=>document.getElementById(id);
const unavailable='We couldn’t send a code. Try again in a minute or use your password.';
export function setupSignin({client,bind,message,purchase,currentUser,continueSignin}){
  const start=el('access-start'),form=el('signin-form'),verify=el('code-form'),profile=el('first-profile');
  const submit=form.querySelector('[type=submit]'),toggle=el('switch-access'),again=el('send-again');
  const title=el('access-title'),email=el('email-input'),token=el('login-code');
  const change=el('change-email'),password=el('password');
  let byCode=purchase,recipient='',timer,verifiedId,resendAt=0,verifying=false,sending=false;
  function updateResend(){
    const left=Math.max(0,Math.ceil((resendAt-Date.now())/1000));
    again.disabled=sending||verifying||left>0;
    again.textContent=left?'Send another code in '+left+'s':'Send another code';
    if(!left)clearInterval(timer);
  }
  function mode(){
    el('with-password').hidden=el('confirmation-help').hidden=byCode;
    password.disabled=byCode;
    el('code-hint').hidden=!byCode;
    submit.textContent=byCode?'Email me a code':'Sign in';
    toggle.textContent=byCode?'Use my password':'Use an email code';
    title.textContent=byCode?'Continue with email':'Sign in';
    el('status').textContent='';
  }
  mode();
  toggle.onclick=()=>{byCode=!byCode;mode();(email.value&&!byCode?password:email).focus();};
  async function send(){
    const address=email.value.trim();
    sending=true;
    email.readOnly=toggle.disabled=change.disabled=again.disabled=true;
    try{
      const response=await fetch('/api/signin-code',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({email:address}),signal:AbortSignal.timeout(16000)});
      if(response.status===428){
        const help='There have been several code requests on this network. Sign in with your password or try a new code in 15 minutes.';
        if(!verify.hidden){
          message(help+' You can still enter the latest code here.',true);
        }else{
          byCode=false;mode();password.focus();message(help,true);
        }
        return;
      }
      if(!response.ok)throw new Error(response.status===429?'Please wait before requesting another code. You can also use your password.':unavailable);
      recipient=address;
      start.hidden=true;verify.hidden=false;
      document.querySelector('.form-intro').hidden=true;el('purchase-account-note').hidden=true;
      title.textContent='Check your email';
      el('code-recipient').textContent='Enter the latest code sent to '+recipient+'. Check your spam folder if you don’t see it.';
      token.value='';token.focus();
      clearInterval(timer);
      resendAt=Date.now()+60000;
      timer=setInterval(updateResend,1000);
    }catch(e){
      throw new Error(e.message?.startsWith('Please wait')?e.message:unavailable);
    }finally{sending=false;email.readOnly=toggle.disabled=change.disabled=false;updateResend();}
  }
  again.onclick=async()=>{
    const button=verify.querySelector('[type=submit]');
    button.disabled=true;el('status').textContent='';
    try{await send();}catch(e){message(e.message,true);}finally{button.disabled=false;}
  };
  change.onclick=()=>{
    clearInterval(timer);verify.hidden=true;start.hidden=false;recipient='';token.value='';mode();email.focus();
    el('purchase-account-note').hidden=!purchase;
  };
  bind('signin-form',async f=>{
    if(byCode)return send();
    toggle.disabled=true;
    try{
      const {data,error}=await client.auth.signInWithPassword({email:String(f.get('email')).trim(),password:f.get('password')});
      if(error)throw new Error('We could not sign you in. Check your email and password, and confirm your email if needed.');
      await continueSignin(data.user);
    }finally{toggle.disabled=false;}
  });
  bind('code-form',async f=>{
    if(verifying||sending)return;
    verifying=true;
    change.disabled=again.disabled=true;
    try{
      const {data,error}=await client.auth.verifyOtp({type:'email',email:recipient,token:String(f.get('token')).trim()});
      if(error||!data.user?.email_confirmed_at||!data.session||data.user.email?.toLowerCase()!==recipient.toLowerCase()){
        token.select();throw new Error('We couldn’t verify that code. Enter the latest one or request another.');
      }
      verifiedId=data.user.id;
      clearInterval(timer);token.value='';verify.hidden=true;
      const state=shirtState(verifiedId,true);
      try{
        const row=await client.from('profiles').select('id,archived_at').eq('auth_user_id',verifiedId).maybeSingle();
        if(row.error||row.data?.archived_at)throw new Error();
        if(row.data){await continueSignin(data.user);return;}
        await bindShirt(client,data.user,state);
        title.textContent='One last detail';
        profile.hidden=false;el('first-name').focus();
      }catch{location.assign('/account.html');}
    }finally{verifying=false;change.disabled=false;updateResend();}
  });
  bind('first-profile',async f=>{
    const user=await currentUser();
    if(!user?.email_confirmed_at||user.id!==verifiedId)throw new Error('Sign in again to finish setting up your profile.');
    const fields=validateProfile({full_name:f.get('name'),handle:'',network_visibility:'private'});
    const created=await client.from('profiles').insert({...fields,auth_user_id:user.id}).select('id').single();
    if(created.error&&created.error.code!=='23505')throw new Error('Your profile could not be saved. Please try again.');
    await continueSignin(user);
  });
}
