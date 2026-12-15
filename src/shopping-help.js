import {money} from './design-model.js';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export function shippingAmount(minor,currency){
  if(minor===0)return 'Included';
  return Number.isInteger(minor)&&minor>0?money(minor,currency):'Confirmed at checkout';
}
export function shoppingHelp(shop=null,{orderNumber=null,sizeGuideAction=null,onStatus=null}={}){
  const help=node('details',undefined,'shopping-help');
  help.append(node('summary',orderNumber!=null?'Need help with this order?':'Shipping, sizing & order questions'));
  const content=node('div',undefined,'shopping-help-copy');
  help.append(content);
  function render(info){
    onStatus?.(info);
    content.replaceChildren();
    if(orderNumber==null){
      const size=node(sizeGuideAction?'button':'a','See garment measurements','secondary');
      if(sizeGuideAction){size.type='button';size.onclick=sizeGuideAction;}else size.href='/sizes.html';
      content.append(node('p','Check the garment-specific measurements before choosing your size. Model imagery is representative, and the exact print proof shows what is printed.'),size);
      if(info?.fulfillment_note)content.append(node('p',info.fulfillment_note));
      const shipping=info?.shipping_minor;
      if(Number.isInteger(shipping)&&shipping>=0){
        const rate=shipping===0?'We cover U.S. shipping on every order.':'U.S. shipping is '+money(shipping)+' per order.';
        content.append(node('p',rate+' Tax and any store credit are confirmed in secure checkout.'));
      }else content.append(node('p','Shipping and tax are confirmed in secure checkout.'));
      content.append(node('p','Each shirt is personalized. Ask about changes, cancellations or returns before ordering if you are unsure.'));
    }else content.append(node('p','For a wrong item, printing defect, delivery issue or return question, have your order number ready. You can also reply to a shipment notice when one is available.'));
    const email=info?.support_email;
    if(typeof email==='string'&&/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)){
      const contact=node('a','Contact customer support','secondary');contact.href='mailto:'+email+(orderNumber!=null?'?subject='+encodeURIComponent('NotAI order #'+orderNumber):'');
      content.append(contact);
    }else if(orderNumber==null)content.append(node('p','If a support address is not displayed, please resolve any questions before placing an order.'));
  }
  render(shop);
  // Public, read-only shop information. Never use this response to authorize a purchase.
  if(!shop)fetch('/api/shop-status').then(r=>r.ok?r.json():null).then(info=>{if(info)render(info);}).catch(()=>{});
  return help;
}
