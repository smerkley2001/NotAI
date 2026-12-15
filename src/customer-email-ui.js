const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
async function request(action,{body,auth=true,client,writes=false}={}){
 const headers={};let userId;
 if(auth){const {data}=await client.auth.getSession();if(!data.session)throw Error('Sign in to continue.');headers.Authorization='Bearer '+data.session.access_token;userId=data.session.user.id;}
 if(body!==undefined){headers['Content-Type']='application/json';if(auth&&!writes)throw Error('Changes are disabled in this preview.');}
 const response=await fetch('/api/customer-mail?action='+action,{headers,method:body===undefined?'GET':'POST',...(body!==undefined?{body:JSON.stringify(body)}:{})});
 if(auth){const {data}=await client.auth.getSession();if(data.session?.user.id!==userId)throw Error('Your account changed. Refresh this page.');}
 const result=await response.json();if(!response.ok)throw Error(result.error||'Email settings are unavailable.');return result;
}
export async function mountEmailPreferences(host,client,writes){
 let config;try{config=await request('status',{auth:false});}catch{return;}if(!config.enabled)return;
 const panel=el('section',undefined,'card');panel.id='email-preferences';panel.append(el('h2','Email preferences'),el('p','Order confirmation, delivery and earned-credit messages are transactional. These two optional messages are off unless you choose them.','meta'));
 const form=el('form'),remind=el('input'),story=el('input'),status=el('p'),save=el('button','Save email preferences','primary');remind.type=story.type='checkbox';save.type='submit';status.setAttribute('role','status');
 function label(input,text){const label=el('label',undefined,'check');label.append(input,el('span',text));return label;}
 form.append(label(remind,'Email me an occasional reminder about an incomplete checkout.'),label(story,'Invite me to share a shirt photo or story after delivery.'),save,status);panel.append(form);host.append(panel);
 try{const p=await request('preferences',{client});remind.checked=p.checkout_reminders;story.checked=p.story_invitations;}catch(e){status.textContent=e.message;save.disabled=remind.disabled=story.disabled=true;return;}
 form.onsubmit=async e=>{e.preventDefault();save.disabled=true;try{await request('preferences',{client,writes,body:{checkout_reminders:remind.checked,story_invitations:story.checked}});status.textContent='Your preferences are saved.';}catch(error){status.textContent=error.message;}finally{save.disabled=false;}};
}
export async function mountEmailOwner(host,client,writes){
 try{
  const d=await request('owner-status',{client});host.replaceChildren(el('h2','Customer email delivery'),el('p',d.sending?'Transactional sender enabled. Optional mail also requires consent and a business mailing address.':'Delivery is disabled; no customer emails will be sent.','meta'));
  const dl=el('dl',undefined,'cost-rows');
  for(const item of d.items||[]){const row=el('div');row.append(el('dt',item.kind.replaceAll('_',' ')+' · '+item.state),el('dd',String(item.count)));dl.append(row);}
  host.append(dl);if(!d.items?.length)host.append(el('p','No new customer email jobs yet. Historic orders are not backfilled.','meta'));
  if(d.sending&&writes){const button=el('button','Process due notifications','secondary');button.type='button';button.onclick=async()=>{if(!confirm('Send eligible queued customer notifications now? Current consent and order status will be checked.'))return;button.disabled=true;try{await request('process-due',{client,writes,body:{confirmed:true}});await mountEmailOwner(host,client,writes);}catch(e){host.append(el('p',e.message,'message error'));button.disabled=false;}};host.append(button);}
  host.append(el('p','Review entries marked review against the provider delivery log before retrying. Automatic retries stop before the deduplication window expires.','meta'));
 }catch(e){host.replaceChildren(el('h2','Customer email delivery'),el('p',e.message,'meta'));}
}
export function mountUnsubscribe(){
 const token=new URLSearchParams(location.hash.slice(1)).get('unsubscribe'),button=document.getElementById('unsubscribe'),status=document.getElementById('unsubscribe-status');
 if(!token){button.hidden=true;status.textContent='Use the link in your email or manage your account email preferences.';return;}
 // A GET or email preview never changes consent. Require the visitor to click.
 button.onclick=async()=>{button.disabled=true;try{await request('unsubscribe',{auth:false,body:{token}});status.textContent='You have been unsubscribed from optional NotAI emails. Order and delivery notifications are not affected.';button.hidden=true;history.replaceState(null,'',location.pathname);}catch(e){status.textContent=e.message;button.disabled=false;}};
}
