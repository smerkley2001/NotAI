import {customerText,messageParagraph} from './customer-text.js';
import {ownerPager} from './owner-list.js';
import {pageInfo} from './owner-list-state.js';
import {client,requireWrites,writesEnabled} from './member.js';

const reasons={cancel:'Cancellation before production',damaged:'Damaged shirt',defective:'Defect or print problem',incorrect:'Incorrect item',delivery:'Order or delivery question'};
function el(tag,text,cls){
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function summary(item){
  const block=el('div',null,'review-note');
  block.append(el('strong',reasons[item.reason]),el('p',new Date(item.created_at).toLocaleString(),'meta'),messageParagraph(item.message));
  if(item.decision)block.append(el('strong',item.decision==='cancelled'?'Cancellation confirmed':'Cancellation declined'));
  if(item.reply)block.append(el('strong','Shop response'),messageParagraph(item.reply));
  return block;
}
function messageBox(label){
  const field=el('label',label),input=el('textarea');
  input.maxLength=600;input.required=true;input.rows=3;
  field.append(input);
  return {field,input};
}
async function request(order_id,body){
  const {data:{session}}=await client.auth.getSession();
  if(!session)throw new Error('Please sign in again.');
  const headers={Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'};
  const response=await fetch('/api/order-help'+(body?'':'?order='+encodeURIComponent(order_id)),{headers,
    ...(body?{method:'POST',body:JSON.stringify({order_id,...body})}:{}),cache:'no-store'});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!Array.isArray(result?.requests))throw new Error(result?.error||'Order help is unavailable. Try again in a moment.');
  return result;
}
export function orderHelp(id,order){
  const panel=el('details',null,'shopping-help');
  const heading=el('summary','Request a review'),content=el('div',null,'shopping-help-copy');
  panel.append(heading,content);
  async function load(){
    content.replaceChildren(el('p','Checking for updates…'));
    try{render(await request(id));}catch(e){
      const retry=el('button','Try again','secondary');retry.type='button';retry.onclick=load;
      content.replaceChildren(el('p',e.message),retry);
    }
  }
  function render({cancel,requests}){
    const latest=requests[0],waiting=requests.filter(item=>!item.reply),history=requests.filter(item=>item.reply);
    const cancellation=waiting.some(item=>item.reason==='cancel'),question=waiting.some(item=>item.reason!=='cancel');
    heading.textContent=cancellation?'Cancellation requested':question?'Review requested':latest?'Shop response · Request a review':'Request a review';
    content.replaceChildren();
    for(const item of waiting)content.append(summary(item));
    if(waiting.length){
      const status=el('p','Request received. Check this order for a response.'+(cancellation?' Your order is still active until cancellation is confirmed.':''),'message');
      status.setAttribute('role','status');content.append(status);
    }
    if(history.length)content.append(summary(history[0]));
    if(!question||cancel&&!cancellation){
      const form=el('form'),choose=el('label','What can we help with?'),reason=el('select');
      reason.required=true;reason.add(new Option('Choose a reason',''));
      for(const [key,title] of Object.entries(reasons)){
        if(key==='cancel'?(!cancel||cancellation):question)continue;
        if(!['cancel','delivery'].includes(key)&&!['shipped','partially_shipped','delivered','returned'].includes(order.fulfillment_status))continue;
        reason.add(new Option(title,key));
      }
      if(question&&cancel&&!cancellation)reason.value='cancel';
      choose.append(reason);
      const {field,input}=messageBox('Describe the issue');
      const button=el('button','Submit request','primary'),status=el('p',null,'meta');
      status.setAttribute('role','status');
      form.append(choose,field,el('p','Keep card details, passwords and codes out of your message. Requests are reviewed by the shop and do not automatically cancel or refund an order.','hint'),status,button);
      form.onsubmit=async e=>{
        e.preventDefault();button.disabled=true;status.textContent='Sending…';
        try{
          requireWrites();
          render(await request(id,{previous:latest?.id||null,reason:reason.value,message:customerText('help',input.value)}));heading.focus();
        }catch(error){status.textContent=error.message;button.disabled=false;}
      };
      content.append(form);
    }
    if(history.length>1){
      const previous=el('details');previous.append(el('summary','Previous requests'));
      for(const item of history.slice(1))previous.append(summary(item));content.append(previous);
    }
  }
  if(writesEnabled)load();
  else content.append(el('p','Order help is available in the live shop.'));
  return panel;
}

export function deskRequests(data,answer,reviewCancellation,fetchPage,drafts){
  const panel=el('section',null,'card');
  panel.append(el('h2','Customer requests'),el('p','Replies appear on the customer’s order. Use the existing cancellation and refund controls for any financial action.','meta'));
  const list=el('div');panel.append(list);
  const pager=ownerPager({root:list,noun:'open requests',label:'Customer request pages',onPage:load});
  let info,sequence=0;
  async function load(page){
    const version=++sequence;
    pager.pending();
    try{
      const next=await fetchPage(page);
      if(version===sequence)draw(next,true);
    }catch{if(version===sequence)pager.error(()=>load(page));}
  }
  function draw({requests,requestPage},focus=false){
    info=requestPage||pageInfo(requests.length);
    list.replaceChildren();pager.update(info,{focus});
    if(!info.total){panel.remove();return;}
    for(const item of requests)list.append(requestRow(item));
  }
  function requestRow(item){
    const row=el('details',null,'shopping-help'),heading=el('summary','Order #'+item.order_number+' · '+reasons[item.reason]);
    const content=el('div',null,'shopping-help-copy');
    row.append(heading,content);content.append(summary(item));
    if(item.reason==='cancel'){
      const review=el('button','Review cancellation','secondary'),section=el('div');
      review.type='button';review.onclick=()=>reviewCancellation(item,section,review);
      content.append(review,section);
    }
    const form=el('form'),{field,input}=messageBox('Response for customer');
    const cancel=item.reason==='cancel';
    const send=el('button',cancel?(item.cancelled?'Confirm cancellation and reply':'Decline cancellation and reply'):'Post response and close request','primary'),status=el('p',null,'meta');
    status.setAttribute('role','status');
    input.value=drafts.get(item.id)||'';
    input.oninput=()=>drafts.set(item.id,input.value);
    form.append(field);
    if(cancel){
      const confirm=el('label',null,'check'),check=el('input');
      check.type='checkbox';check.required=true;
      confirm.append(check,document.createTextNode(item.cancelled?'I confirmed this order is cancelled.':'I’m declining this cancellation. This releases the production hold.'));
      form.append(confirm);
    }
    form.append(status,send);
    form.onsubmit=async e=>{
      e.preventDefault();send.disabled=true;
      try{
        await answer(item,customerText('help',input.value),cancel?(item.cancelled?'cancelled':'declined'):undefined);
        drafts.delete(item.id);row.remove();
        if(info.total===1)panel.remove();
        else await load(info.page);
      }catch(error){status.textContent=error.message;send.disabled=false;}
    };
    content.append(form);return row;
  }
  draw(data);
  return panel;
}
