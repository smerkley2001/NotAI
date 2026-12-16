import {protectView} from './private-view.js';
import {member,client,requireWrites,login,fail,notify} from './member.js';
function el(tag,text){const e=document.createElement(tag);e.textContent=text||'';return e;}
function button(label,callback){
  const b=el('button',label);b.type='button';b.className='secondary';
  b.onclick=async()=>{b.disabled=true;try{await callback();}catch(error){fail(error);}finally{b.disabled=false;}};return b;
}
export function handoffControls(id){
  const panel=el('details'),input=el('input');input.readOnly=true;input.hidden=true;input.setAttribute('aria-label','Private shirt handoff link');input.onclick=()=>input.select();
  async function manage(cancel){
    requireWrites();const {data,error}=await client.rpc('manage_shirt_handoff',{p_shirt:id,p_cancel:cancel});if(error)throw error;
    input.value=cancel?'':new URL('/wearer.html#'+data,location.origin).href;input.hidden=cancel;
    if(!cancel){input.focus();input.select();}notify(cancel?'Handoff link cancelled.':'Copy this private link and send it to the wearer.');
  }
  panel.append(el('summary','Give this shirt to its wearer'),el('p','Match the short address on the shirt to its listing. You can also scan the QR and match the last six characters of its address. Send the private link to its wearer. It expires in seven days. Creating a new link cancels the previous one. After acceptance, the wearer controls the story and future referral credits.'),button('Create private handoff link',()=>manage(false)),input,button('Cancel handoff link',()=>manage(true)));return panel;
}
async function claimPage(){
  protectView(client);
  const key='notai-private-shirt-handoff',fragment=location.hash.slice(1);
  if(fragment){history.replaceState(null,'','/wearer.html');sessionStorage.removeItem(key);if(/^[a-f0-9]{64}$/.test(fragment))sessionStorage.setItem(key,fragment);}
  const token=sessionStorage.getItem(key),host=document.getElementById('handoff-actions');
  if(!token){notify('Open the private handoff link shared by your shirt’s buyer.');return;}
  const account=await member();
  if(!account){
    const signup=el('a','Create an account');signup.href='/signup.html?next=/wearer.html';host.append(button('Sign in to accept',()=>login('/wearer.html')),signup,el('p','If you confirm your account on another device, reopen the private link there.'));return;
  }
  if(!account.profile){const a=el('a','Complete my profile');a.href='/account.html';host.append(a,el('p','Then reopen your private link.'));return;}
  host.append(el('p','Accept as '+(account.profile.full_name||'the signed-in wearer')+'?'),button('Accept this shirt',async()=>{
    requireWrites();const {error}=await client.rpc('claim_shirt_handoff',{p_token:token});
    if(error)throw new Error('This link is expired, cancelled, already used, or unavailable for this account. Ask the buyer to check the handoff.');
    sessionStorage.removeItem(key);location.replace('/network.html');
  }));
}
if(document.body.dataset.page==='wearer')claimPage().catch(fail);
