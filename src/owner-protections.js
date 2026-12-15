import {customerText} from './customer-text.js';
import {el,growthRequest} from './growth-ui.js';
import {money} from './design-model.js';
import {ownerPager} from './owner-list.js';
import {pageInfo} from './owner-list-state.js';
import {writesEnabled} from './member.js';

function reviewCard(item,commit){
 const row=el('details',undefined,'shopping-help');
 row.append(el('summary','Order #'+item.order_number+' · '+money(item.amount,item.currency)+' credit'));
 const content=el('div',undefined,'shopping-help-copy');
 content.append(el('p',item.reason==='address'?'The shipping address matches a previous order by the referrer.':'Several orders earned a reward for the same referrer within 24 hours.'),
   el('p','Check the order before releasing credit. Your note and decision are private. The buyer’s order stays unchanged.','meta'));
 const label=el('label','Review note'),note=el('textarea');note.maxLength=300;note.required=true;note.rows=2;note.oninput=()=>note.setCustomValidity('');label.append(note);
 const form=el('form'),buttons=el('div',undefined,'card-actions');
 const approve=el('button','Approve credit','primary'),decline=el('button','Decline credit','secondary');
 for(const button of [approve,decline])button.disabled=!writesEnabled;
 buttons.append(approve,decline);
 form.append(label,buttons);
 form.onsubmit=event=>{
   event.preventDefault();
   if(!event.submitter)return;
   let value;
   try{value=customerText('decision',note.value);}
   catch(error){note.setCustomValidity(error.message);note.reportValidity();return;}
   const accepted=event.submitter===approve;
   if(!confirm((accepted?'Release '+money(item.amount,item.currency)+' in store credit':'Decline the referral credit')+' for order #'+item.order_number+'?'))return;
   commit({action:'review',id:item.id,decision:accepted?'approved':'declined',note:value},'Review saved for order #'+item.order_number+'.');
 };
 content.append(form);row.append(content);return row;
}

export function mountProtections(host){
 const summary=el('summary','Shop safeguards'),status=el('p','Loading today’s activity…','meta');
 const controls=el('div',undefined,'stack'),activity=el('div',undefined,'stack'),reviews=el('div',undefined,'stack');
 const refresh=el('button','Refresh activity','secondary');
 refresh.type='button';status.setAttribute('role','status');
 controls.append(activity,el('h3','Referral credits awaiting review'),reviews);
 host.replaceChildren(summary,status,controls,refresh);
 const pager=ownerPager({root:reviews,noun:'held credits',label:'Referral review pages',onPage:page=>load(page,null,true)});
 let current=1,busy=false;
 const save=(body,message)=>load(current,body,false,message);
 async function load(page,body,focus=false,message=''){
  if(busy)return;
  busy=true;refresh.disabled=true;controls.inert=true;
  status.textContent=body?'Saving…':'Loading today’s activity…';
  try{
   const data=await growthRequest('protections',{query:{page},body:body||undefined,auth:true});
   current=data.page;
   const info=pageInfo(data.count,current),limit=data.ai_limit,used=data.ai_spend;
   const exhausted=limit-used<Math.min(data.wording_cost,data.image_cost);
   const warn=data.step_up>0||data.blocked>0||data.mail_alert;
   summary.textContent='Shop safeguards · '+(data.count?data.count+' to review':'No held credits')+(warn?' · Check sign-ins':'')+(exhausted?' · AI paused':limit-used<data.image_cost?' · Images paused':'');
   status.textContent=(message?message+' ':'')+'Today, Central time · '+money(used)+' of '+money(limit)+' estimated AI cost · '+data.codes+' sign-in emails reserved';
   activity.replaceChildren();
   if(warn)activity.append(el('p',(data.mail_alert?'Sign-in email volume has reached the daily alert threshold. ':'')+
    data.step_up+' requests required a password and '+data.blocked+' reached a rate limit. Check your mail provider for actual costs.','message'));
   activity.append(el('p','An alert appears here at 100 sign-in emails in a day or when unusual activity is blocked. Counts exclude email addresses, codes and network details.','meta'));
   const form=el('form',undefined,'owner-filters'),label=el('label','Daily AI limit (USD)'),amount=el('input'),submit=el('button','Save limit','secondary');
   amount.type='number';amount.inputMode='decimal';amount.required=true;amount.step='0.01';amount.min='0';amount.max='1000';
   amount.value=(limit/100).toFixed(2);amount.disabled=submit.disabled=!writesEnabled;
   label.append(amount);form.append(label,submit);
   form.onsubmit=e=>{
    e.preventDefault();
    const cents=Math.round(amount.valueAsNumber*100);
    if(cents!==limit)save({action:'limit',cents,expected:limit},'Daily limit saved.');
   };
   activity.append(form,el('p','Each attempt reserves '+money(data.wording_cost)+' for wording or '+money(data.image_cost)+' for an image, including failed attempts. Estimates can differ from the provider bill. Zero pauses AI. Designing and buying stay available.','meta'));
   reviews.replaceChildren(...data.items.map(item=>reviewCard(item,save)));
   pager.update(info,{focus});
  }catch(error){
   status.textContent=error.message+' Refresh to check the latest activity.';
  }finally{busy=false;controls.inert=false;refresh.disabled=false;}
 }
 refresh.onclick=()=>load(current);
 load(1);
}
