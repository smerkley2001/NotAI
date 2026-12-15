import {money} from './design-model.js';
const rate=document.getElementById('shipping-rate');
async function showHelp(){
 const response=await fetch('/api/shop-status',{cache:'no-store'});
 if(!response.ok)return;
 const info=await response.json();
 if(info.ordering_open&&Number.isSafeInteger(info.shipping_minor)&&info.shipping_minor>=0){
  rate.textContent=info.shipping_minor===0?'U.S. shipping is included in the shirt price. Applicable tax is calculated at checkout.':
    'Standard U.S. shipping is '+money(info.shipping_minor)+' per order. Applicable tax is calculated at checkout.';
 }
}
showHelp().catch(()=>{});
