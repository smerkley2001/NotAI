import {ownerPager} from './owner-list.js';
import {pageInfo} from './owner-list-state.js';
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
async function request(action,{body,auth=true,client,writes=false,accountId}={}){
 const headers={};let userId;
 if(auth){const {data}=await client.auth.getSession();if(!data.session)throw Error('Sign in to continue.');headers.Authorization='Bearer '+data.session.access_token;userId=data.session.user.id;}
 if(accountId&&accountId!==userId)throw Error('Your account changed. Refresh this page.');
 if(body!==undefined){headers['Content-Type']='application/json';if(auth&&!writes)throw Error('Changes are disabled in this preview.');}
 const response=await fetch('/api/customer-mail?action='+action,{headers,method:body===undefined?'GET':'POST',...(body!==undefined?{body:JSON.stringify(body)}:{})});
 if(auth){const {data}=await client.auth.getSession();if(data.session?.user.id!==userId)throw Error('Your account changed. Refresh this page.');}
 const result=await response.json();if(!response.ok)throw Error(result.error||'Email settings are unavailable.');return result;
}
export async function mountEmailPreferences(host,client,writes){
 if(host.querySelector('#email-preferences'))return;
 const panel=el('section',undefined,'card');panel.id='email-preferences';host.append(panel);
 const status=el('p');status.setAttribute('role','status');
 const form=el('form'),remind=el('input'),story=el('input'),save=el('button','Save email preferences','primary');
 remind.type=story.type='checkbox';save.type='submit';
 function label(input,text){const label=el('label',undefined,'check');label.append(input,el('span',text));return label;}
 form.append(label(remind,'Email me an occasional reminder about an incomplete checkout.'),
   label(story,'Invite me to share a shirt photo or story after delivery.'),save);
 const retry=el('button','Retry loading preferences','secondary');retry.type='button';retry.hidden=true;
 const details=el('p',undefined,'meta');
 panel.append(el('h2','Email preferences'),details,form,status,retry);
 function busy(pending){
   form.setAttribute('aria-busy',String(pending));
   save.disabled=remind.disabled=story.disabled=pending||!writes;
 }
 function reflect(prefs){
   if(typeof prefs?.checkout_reminders!=='boolean'||typeof prefs.story_invitations!=='boolean')throw Error('Could not verify your email preferences.');
   remind.checked=prefs.checkout_reminders;story.checked=prefs.story_invitations;
 }
 let accountId;
 async function load(){
   busy(true);retry.hidden=true;status.textContent='Loading preferences…';
   try{
     const {data}=await client.auth.getSession();
     if(!data.session||accountId&&accountId!==data.session.user.id)throw Error('Your account changed. Refresh this page.');
     accountId=data.session.user.id;
     const config=await request('status',{auth:false});
     if(!config.enabled){panel.remove();return;}
     details.textContent='These choices only affect optional emails. '+(config.optional===false?
       'Optional emails are paused. Your preferences will apply when delivery resumes.':
       'Order and referral credit updates are automatic.');
     reflect(await request('preferences',{client,accountId}));
     status.textContent='';busy(false);
   }catch(error){status.textContent=error.message;retry.hidden=false;}
 }
 retry.onclick=load;
 form.onchange=()=>{status.textContent='Unsaved changes';};
 form.onsubmit=async event=>{
   event.preventDefault();
   if(save.disabled)return;
   const body={checkout_reminders:remind.checked,story_invitations:story.checked};
   busy(true);status.textContent='Saving preferences…';
   try{
     reflect(await request('preferences',{client,writes,body,accountId}));
     status.textContent='Your preferences are saved.';
   }catch(error){status.textContent=error.message;}finally{busy(false);}
 };
 await load();
}
function deliveryResult(result){
 if(result.state==='disabled')return 'Delivery is disabled. No messages were sent.';
 if(result.state==='retry_pending')return 'Processing failed. Check the queue and try again later.';
 if(result.state!=='processed')return 'Processing could not be confirmed. Check the delivery queue.';
 const {sent=0,failed=0,cancelled=0}=result;
 if(!sent&&!failed&&!cancelled)return 'No notifications were due.';
 const counts=sent+' sent, '+failed+' failed, '+cancelled+' cancelled.';
 return failed?counts+' Check the queue for retries and messages that need review.':counts;
}
export async function mountEmailOwner(host,client,writes){
 const status=el('p');status.setAttribute('role','status');
 const summary=el('div'),action=el('button','Process due notifications','secondary');action.type='button';action.hidden=true;
 host.replaceChildren(el('h2','Customer email delivery'),summary,action,status,
   el('p','Check messages marked for review against the delivery log. An uncertain delivery can be closed without resending.','meta'));
 const container=el('section'),rows=el('div');
 container.hidden=true;container.append(el('h3','Needs review'),rows);host.append(container);
 const pager=ownerPager({root:rows,noun:'notifications',label:'Notification review pages',onPage:p=>refresh(p,true)});
 let currentPage=1;
 function itemRow(item,d){
   const row=el('article',undefined,'card');
   row.append(el('strong',item.kind.replaceAll('_',' ')+(item.order_number?' · Order #'+item.order_number:'')),
     el('p',(item.first_attempt?'First attempted ':'Queued ')+new Date(item.first_attempt||item.created_at).toLocaleString(),'meta'),
     el('p','Delivery reference · notai-customer/'+item.id,'meta'));
   const optional=['checkout_reminder','story_invite'].includes(item.kind);
   const controls=el('div',undefined,'card-actions');
   function option(label,decision,prompt){
     const button=el('button',label,'secondary');button.type='button';
     button.onclick=async()=>{
       if(!confirm(prompt))return;
       pager.pending();action.disabled=true;
       try{
         await request('resolve-review',{client,writes,body:{job:item.id,decision,confirmed:true}});
         status.textContent=decision==='close'?'Review closed. No message was sent.':'Notification queued for a new eligibility check.';
       }catch(error){status.textContent=error.message;}
       finally{action.disabled=false;await refresh(currentPage,true);}
     };
     controls.append(button);
   }
   if(item.first_attempt)row.append(el('p','Delivery could not be confirmed. Automatic resending is blocked to avoid duplicates.'));
   if(writes){
     if(!item.first_attempt&&d.sending&&(!optional||d.optional))
       option('Requeue unsent message','requeue','Recheck this unsent message for delivery? Current consent and order status will be checked.');
     option('Close without sending','close','Close this notification after checking the delivery log? It will not be sent again.');
   }
   row.append(controls);return row;
 }
 async function refresh(page=currentPage,focus=false){
   pager.pending();
   try{
     const d=await request('owner-status&page='+page,{client});
     summary.replaceChildren(el('p',!d.sending?'Delivery is disabled.':d.optional?
       'Delivery is enabled. Optional emails require customer consent.':
       'Transactional delivery is enabled. Optional emails are paused until a business mailing address is configured.','meta'));
     const dl=el('dl',undefined,'cost-rows');
     for(const item of d.items||[]){
       const row=el('div');row.append(el('dt',item.kind.replaceAll('_',' ')+' · '+item.state),el('dd',String(item.count)));dl.append(row);
     }
     summary.append(dl.childElementCount?dl:el('p','No customer email jobs yet.','meta'));
     const info=d.reviewPage||pageInfo(0);
     currentPage=info.page;
     container.hidden=!info.total;
     rows.replaceChildren(...(d.reviews||[]).map(item=>itemRow(item,d)));
     pager.update(info,{focus:focus&&info.total>0});
     action.hidden=!d.sending||!writes;
   }catch(error){
     action.hidden=true;container.hidden=true;rows.replaceChildren();
     const retry=el('button','Refresh queue','secondary');retry.type='button';retry.onclick=()=>{retry.disabled=true;refresh();};
     summary.replaceChildren(el('p',error.message,'message error'),retry);
   }
 }
 action.onclick=async()=>{
   if(action.disabled||!confirm('Send eligible queued customer notifications now? Current consent and order status will be checked.'))return;
   action.disabled=true;status.textContent='Processing due notifications…';
   try{
     const result=await request('process-due',{client,writes,body:{confirmed:true}});
     status.textContent=deliveryResult(result);
   }catch(error){status.textContent=error.message;}
   finally{await refresh();action.disabled=false;}
 };
 await refresh();
}
export function mountUnsubscribe(){
 const token=new URLSearchParams(location.hash.slice(1)).get('unsubscribe'),button=document.getElementById('unsubscribe'),status=document.getElementById('unsubscribe-status');
 if(!token){button.hidden=true;status.textContent='Use the link in your email or manage your account email preferences.';return;}
 // A GET or email preview never changes consent. Require the visitor to click.
 button.onclick=async()=>{button.disabled=true;try{await request('unsubscribe',{auth:false,body:{token}});status.textContent='You have been unsubscribed from optional NotAI emails. Order and delivery notifications are not affected.';button.hidden=true;history.replaceState(null,'',location.pathname);}catch(e){status.textContent=e.message;button.disabled=false;}};
}
