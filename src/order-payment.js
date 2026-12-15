import {client,writesEnabled} from './member.js';

export function unpaidOrder(order){
  return ['pending','failed'].includes(order.payment_status)&&order.fulfillment_status==='unfulfilled';
}
export function paymentLabel(order){
  if(order.payment_status==='failed'&&order.fulfillment_status==='cancelled')return 'Cancelled · Unpaid';
  if(unpaidOrder(order)&&order.payment_status==='failed')return 'Payment incomplete · Unfulfilled';
  return 'Payment: '+order.payment_status.replaceAll('_',' ')+' · '+order.fulfillment_status.replaceAll('_',' ');
}
function element(tag,text,cls){
  const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;
}

export function paymentPanel(id,number,onFinished,replacement=false){
  const panel=element('section',null,'card');
  const heading=element('h2','Payment for this order'),message=element('p','Checking payment status…');
  message.setAttribute('role','status');
  const actions=element('div',null,'card-actions');
  panel.append(heading,message,actions);
  let busy=false;
  function button(label,handler,primary=false){
    const b=element('button',label,primary?'primary':'secondary');
    b.type='button';b.onclick=handler;actions.append(b);return b;
  }
  function show(state,quote){
    actions.replaceChildren();
    if(state==='cancelled'||state==='finished'){onFinished();return;}
    if(state==='price_changed'){
      const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:quote.currency}).format(n/100);
      message.textContent='Your 24-hour price hold has ended. Shirts and shipping were '+money(quote.old_items+quote.old_shipping)+' and are now '+money(quote.new_items+quote.new_shipping)+', before tax and store credit. Continuing closes this unpaid order and opens a new checkout with your saved design.';
      button('Accept updated price and review checkout',()=>request('replace',quote),true);
      button('Cancel unpaid order',confirmCancel);return;
    }
    if(state==='retryable'){
      message.textContent='The connection was interrupted before a payment link was confirmed. Retry this same order without making another reservation.';
      button('Retry this payment link',()=>request('resume'),true);
      button('Refresh payment status',()=>request('refresh'));return;
    }
    if(state==='unpaid'||state==='expired'){
      message.textContent=state==='expired'?'The previous checkout has ended. You can open a new payment link for this same order or cancel it.':'This order is awaiting payment. Continue to secure checkout or cancel the unpaid order.';
      button('Complete payment',()=>request('resume'),true);
      button('Cancel unpaid order',confirmCancel);
    }else{
      message.textContent=state==='processing'?'Stripe is confirming this payment. You can check for an update here.':'The payment provider has not confirmed the status yet. Refresh to check again. If this persists, contact the shop with order #'+number+'.';
      button('Refresh payment status',()=>request('refresh'));
    }
  }
  function confirmCancel(){
    actions.replaceChildren();
    message.textContent='Cancel unpaid order #'+number+'? This closes its payment link. Your saved design stays in My designs.';
    button('Keep order',()=>request('status')).focus();
    button('Yes, cancel order',()=>request('cancel'));
  }
  async function request(action,quote){
    if(busy)return;busy=true;
    for(const b of actions.children)b.disabled=true;
    try{
      const {data}=await client.auth.getSession();
      if(!data.session)throw new Error('Sign in again to manage this order.');
      const response=await fetch('/api/order-payment',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({action,order_id:id,price_quote:quote})});
      const result=await response.json();if(!response.ok)throw new Error(result.error||'Payment status could not be verified.');
      if(result.state==='checkout'){
        const url=new URL(result.url);
        if(url.origin!=='https://checkout.stripe.com')throw new Error('The payment link could not be verified.');
        location.assign(url.href);
      }else if(result.state==='existing_replacement'){
        location.assign('/order.html?id='+encodeURIComponent(result.id));
      }else if(result.state==='replacement'){
        const next=new URL(result.path,location.origin);
        if(next.origin!==location.origin||next.pathname!=='/checkout.html')throw new Error('The updated checkout could not be opened.');
        location.assign(next.href);
      }else show(result.state,result.quote);
    }catch(error){
      message.textContent=error.message||'Unable to check payment status.';
      actions.replaceChildren();button('Refresh payment status',()=>request('refresh'));
    }finally{busy=false;for(const b of actions.children)b.disabled=false;}
  }
  if(writesEnabled&&replacement){
    message.textContent='This unpaid order closed when you accepted updated prices. Your design and selections are saved.';
    button('Review updated checkout',()=>request('replace'),true);
  }else if(writesEnabled)request('status');else message.textContent='Payment controls are unavailable in this preview.';
  return panel;
}
