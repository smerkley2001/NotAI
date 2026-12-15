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
  block.append(el('strong',reasons[item.reason]),el('p',new Date(item.created_at).toLocaleString(),'meta'),el('p',item.message));
  if(item.reply)block.append(el('strong','Shop response'),el('p',item.reply));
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
    const latest=requests[0],pending=latest&&!latest.reply;
    heading.textContent=pending?'Review requested':latest?'Shop response · Request a review':'Request a review';
    content.replaceChildren();
    if(latest)content.append(summary(latest));
    if(pending){
      const status=el('p','Request received. Check this order for a response.'+(latest.reason==='cancel'?' Your order is still active until cancellation is confirmed.':''),'message');
      status.setAttribute('role','status');content.append(status);
    }else{
      const form=el('form'),choose=el('label','What can we help with?'),reason=el('select');
      reason.required=true;reason.add(new Option('Choose a reason',''));
      for(const [key,title] of Object.entries(reasons)){
        if(key==='cancel'&&!cancel)continue;
        if(!['cancel','delivery'].includes(key)&&!['shipped','partially_shipped','delivered','returned'].includes(order.fulfillment_status))continue;
        reason.add(new Option(title,key));
      }
      choose.append(reason);
      const {field,input}=messageBox('Describe the issue');
      const button=el('button','Submit request','primary'),status=el('p',null,'meta');
      status.setAttribute('role','status');
      form.append(choose,field,el('p','Keep card details, passwords and codes out of your message. Requests are reviewed by the shop and do not automatically cancel or refund an order.','hint'),status,button);
      form.onsubmit=async e=>{
        e.preventDefault();button.disabled=true;status.textContent='Sending…';
        try{
          requireWrites();
          render(await request(id,{previous:latest?.id||null,reason:reason.value,message:input.value.trim()}));heading.focus();
        }catch(error){status.textContent=error.message;button.disabled=false;}
      };
      content.append(form);
    }
    if(requests.length>1){
      const history=el('details');history.append(el('summary','Previous requests'));
      for(const item of requests.slice(1))history.append(summary(item));content.append(history);
    }
  }
  if(writesEnabled)load();
  else content.append(el('p','Order help is available in the live shop.'));
  return panel;
}

export function deskRequests(requests,answer,reviewCancellation){
  const panel=el('section',null,'card');
  panel.append(el('h2','Customer requests'),el('p','Replies appear on the customer’s order. Use the existing cancellation and refund controls for any financial action.','meta'));
  for(const item of requests){
    const row=el('details',null,'shopping-help'),heading=el('summary','Order #'+item.order_number+' · '+reasons[item.reason]);
    const content=el('div',null,'shopping-help-copy');
    row.append(heading,content);content.append(summary(item));
    if(item.reason==='cancel'){
      const review=el('button','Review cancellation','secondary'),section=el('div');
      review.type='button';review.onclick=()=>reviewCancellation(item,section,review);
      content.append(review,section);
    }
    const form=el('form'),{field,input}=messageBox('Response for customer');
    const send=el('button','Post response and close request','primary'),status=el('p',null,'meta');
    status.setAttribute('role','status');
    form.append(field,el('p','This closes the request only. It doesn’t change order or payment status.','hint'),status,send);
    form.onsubmit=async e=>{
      e.preventDefault();send.disabled=true;
      try{
        await answer(item,input.value.trim());
        row.remove();if(!panel.querySelector('details'))panel.remove();
      }catch(error){status.textContent=error.message;send.disabled=false;}
    };
    content.append(form);panel.append(row);
  }
  return panel;
}
