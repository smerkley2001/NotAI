import {client,member,requireWrites,notify,fail,login} from './member.js';

const root=document.getElementById('items');
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
function el(tag,text,className){
  const element=document.createElement(tag);
  if(text!=null)element.textContent=text;
  if(className)element.className=className;
  return element;
}
async function call(url,options={}){
  const {data}=await client.auth.getSession();
  if(!data.session)throw new Error('Sign in to continue.');
  const response=await fetch(url,{...options,headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token}});
  if(!response.ok)throw new Error((await response.json()).error||'Please try again.');
  return response;
}
async function post(order,action,extra={}){
  requireWrites();
  return (await call('/api/fulfillment',{method:'POST',body:JSON.stringify({order_id:order.id,action,...extra})})).json();
}
function button(label,style,action){
  const node=el('button',label,style);
  node.type='button';
  node.onclick=async()=>{
    node.disabled=true;
    try{await action();}catch(error){fail(error);}finally{node.disabled=false;}
  };
  return node;
}
function proof(url,label){
  const link=el('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';
  const img=el('img');img.src=url;img.alt=label+' print file, open full size';img.loading='lazy';img.referrerPolicy='no-referrer';
  link.append(img);
  const figure=el('figure');figure.append(link,el('figcaption',label));
  return figure;
}
const costLabels={subtotal:'Shirts and printing',discount:'Printful discount',shipping:'Shipping',tax:'Tax',vat:'VAT',
  additional_fee:'Additional fee',fulfillment_fee:'Fulfillment fee',digitization:'Digitization',retail_delivery_fee:'Delivery fee'};
function showReview(section,order,review,reviewButton){
  section.replaceChildren();
  const recipient=review.recipient;
  const address=el('address',[recipient.name,recipient.address1,recipient.address2,[recipient.city,recipient.state_code,recipient.zip].filter(Boolean).join(' '),recipient.country_code].filter(Boolean).join('\n'));
  const cost=el('dl',null,'fulfillment-costs');
  function amount(label,value){cost.append(el('dt',label),el('dd',money(value)));}
  amount('Customer paid',review.paid_minor);
  for(const [key,value] of Object.entries(review.cost.breakdown)){
    if(value||['tax','shipping'].includes(key))amount(costLabels[key]||key,key==='discount'?-value:value);
  }
  amount('Maximum Printful charge to approve',review.cost.total);
  section.append(el('h3','Ship to'),address,cost);
  for(const [i,unit] of review.units.entries()){
    section.append(el('h3','Shirt '+(i+1)+' · '+unit.product+' · '+unit.color+' · '+unit.size));
    const proofs=el('div',null,'fulfillment-proofs');proofs.append(proof(unit.front,'Personalized front'),proof(unit.back,'QR back · shirt '+(i+1)));section.append(proofs);
  }
  const actions=el('div',null,'card-actions');
  const hold=button('Keep on hold','secondary',()=>{section.replaceChildren();reviewButton.hidden=false;reviewButton.focus();});
  const send=button('Approve and send to Printful','primary',async()=>{
    hold.disabled=true;
    try{
      const result=await post(order,'approve_printful',{quote_id:review.quote_id});
      notify(result.state==='waiting_for_printful'?'Approval saved. Printful is checking the files and costs.':'Order #'+order.order_number+' was submitted to Printful.');
      await load();
    }catch(error){
      section.replaceChildren(el('p',error.message));
      reviewButton.hidden=false;reviewButton.focus();throw error;
    }finally{hold.disabled=false;}
  });
  actions.append(send,hold);
  section.append(el('p','Approval authorizes Printful to charge up to '+money(review.cost.total)+' and print this order.'),actions);
  section.querySelector('h3').tabIndex=-1;section.querySelector('h3').focus();
}
function manualForm(order,card){
  const form=el('form');
  const input=(name,max)=>{const field=el('input');field.placeholder=name;field.setAttribute('aria-label',name+' for order '+order.order_number);field.required=true;field.maxLength=max;return field;};
  const carrier=input('Carrier',100),tracking=input('Tracking number',150),confirmed=el('input');
  confirmed.type='checkbox';confirmed.required=true;
  const label=el('label',null,'check');label.append(confirmed,document.createTextNode('I confirm this complete order has been handed to the carrier.'));
  const submit=el('button','Record shipment','primary');submit.type='submit';
  const key=crypto.randomUUID();
  form.append(carrier,tracking,label,submit);
  form.onsubmit=async event=>{
    event.preventDefault();submit.disabled=true;
    try{await post(order,'record_shipment',{carrier:carrier.value,tracking:tracking.value,request_key:key,confirmed_handoff:confirmed.checked});
      notify('Shipment recorded. The customer can see its tracking details.');card.remove();
    }catch(error){fail(error);}finally{submit.disabled=false;}
  };
  return form;
}
function orderCard(order){
  const card=el('section',null,'card');card.id=order.id;
  const item=order.printful_submissions,ready=order.order_print_jobs?.state==='ready';
  const mapped=Boolean(item)||order.order_items?.some(i=>i.product_snapshot?.fulfillment_provider==='Printful');
  let status=ready?'Print files saved.':'Print files are being prepared.';
  if(mapped&&ready)status=item?.provider_status?'Printful status · '+item.provider_status:item?.state==='submitting'?'Submission in progress.':'Awaiting your approval.';
  if(item?.state==='waiting_for_printful')status='Approved · waiting for Printful to finish checking files and cost.';
  if(item?.state==='awaiting_approval'&&item.review_reason)status=item.review_reason==='price_changed'?'Printful’s price changed. Review the new total.':'Review the current order and artwork before sending.';
  card.append(el('h2','Order #'+order.order_number),el('p',status+(item?.provider_id?' · Printful order #'+item.provider_id:'')));
  const actions=el('div',null,'card-actions'),section=el('div',null,'fulfillment-review');
  if(mapped&&ready&&!item?.submitted_at&&!['needs_attention','waiting_for_printful'].includes(item?.state)){
    const review=button('Review for Printful','secondary',async()=>{
      const data=await post(order,'review_printful');
      review.hidden=true;showReview(section,order,data,review);
    });
    actions.append(review);
  }
  if(item?.provider_id)actions.append(button('Refresh Printful status','secondary',async()=>{
    await post(order,'refresh_printful');await load();notify('Printful status refreshed.');
  }));
  actions.append(button(ready?'Download saved print files':'Prepare print files','secondary',async()=>{
    await post(order,'prepare_print_files');
    if(!ready){await load();notify('Print files are ready for review.');return;}
    const response=await call('/api/fulfillment?order='+order.id),url=URL.createObjectURL(await response.blob());
    const link=el('a');link.href=url;link.download='notai-order-'+order.order_number+'.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }));
  card.append(actions,section);
  if(!mapped)card.append(manualForm(order,card));
  return card;
}
async function load(after=null){
  const data=await (await call('/api/fulfillment'+(after?'?after='+encodeURIComponent(after):''))).json();
  if(!after)root.replaceChildren();else root.querySelector('.load-orders')?.remove();
  if(!after&&!data.orders.length)root.append(el('p','No fully paid orders waiting for fulfillment.'));
  if(!after&&data.returns?.length){
    const section=el('section',undefined,'card');section.append(el('h2','Returned packages'));
    for(const r of data.returns)section.append(el('p','Order #'+r.orders.order_number+' · '+[r.carrier,r.tracking_number].filter(Boolean).join(' ')+' · '+new Date(r.returned_at).toLocaleDateString()+(r.return_reason?' · '+r.return_reason:'')));root.append(section);
  }
  if(!after&&data.notices?.length){
    const section=el('section',undefined,'card');section.append(el('h2','Shipment emails'));
    for(const n of data.notices){
      const row=el('p','Order #'+n.orders.order_number+' · '+(n.state==='review'?'Check the email provider’s delivery log before resending.':n.state==='sending'?'Delivery in progress.':'Waiting to send.'));
      if(n.state==='pending')row.append(button('Retry scheduled email','secondary',async()=>{const result=await post({id:n.order_id},'retry_shipping_email');await load();notify(result.state==='unconfigured'?'Shipment email delivery is not configured.':'Shipment email queue checked.');}));
      section.append(row);
    }root.append(section);
  }
  for(const order of data.orders)root.append(orderCard(order));
  if(data.next){const more=button('Load more orders','secondary',()=>load(data.next));more.classList.add('load-orders');root.append(more);}
  if(!after&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
try{if(await member())await load();else login('/fulfillment.html');}catch(error){fail(error);}
