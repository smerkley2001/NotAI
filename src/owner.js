import {protectView} from './private-view.js';
import {localOwnerList} from './owner-list.js';
import {garmentId,garmentFor,colorLabel} from './garments.js';
import {orderList,appendOrderAge} from './order-list.js';
import {placedDate} from './order-filters.js';
import {mountOwnerMenu} from './owner-menu.js';
import {client,login,notify,fail,requireWrites} from './member.js';
import {money} from './design-model.js';
import {safeNext} from './profile.js';

const $=id=>document.getElementById(id);
const page=document.body.dataset.ownerPage;
let catalogList,catalogData;

// Preserve bookmarked sections and order filters from the former combined page.
function legacyDestination(){
  if(page!=='dashboard')return '';
  const sections={'#orders':'orders','#products-and-sizes':'products','#shipping-settings':'shipping','#payments':'payments'};
  const target=sections[location.hash]||(['number','from','to','payment','production','occasion','page','range'].some(k=>new URLSearchParams(location.search).has(k))?'orders':'');
  return target?'/owner-'+target+'.html'+(target==='orders'?location.search:''):'';
}
async function call(body,query=''){
  const {data:s}=await client.auth.getSession();
  if(!s.session){
    const target=safeNext(location.pathname+location.search);
    login(page==='orders'&&target.startsWith('/owner-orders.html')?target:location.pathname);
    throw new Error('Sign in with your owner account.');
  }
  const response=await fetch('/api/owner'+(query?'?'+query:''),{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+s.session.access_token,'Content-Type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})
  });
  const result=await response.json();if(!response.ok)throw Object.assign(new Error(result.error),{status:response.status});return result;
}
function el(tag,text){const node=document.createElement(tag);node.textContent=text;return node;}
function reveal(){$('owner-content').hidden=false;mountOwnerMenu();}
function clear(){
  $('variant-form').reset();$('variant-id').value='';$('product-name').value='Not AI, Just I - personalized shirt';
  $('price').value='27.99';$('supplier').value='Printful';$('product-style').value='71';
}
function edit(variant){
  for(const [id,key] of [['variant-id','id'],['sku','sku'],['product-name','product_name'],['color','color_key'],['size','size_key'],['supplier','fulfillment_provider'],['supplier-id','provider_variant_id']])$(id).value=variant[key]||'';
  $('product-style').value=String(garmentId(variant));
  $('price').value=(variant.price_minor/100).toFixed(2);$('active').checked=variant.active;
  $('variant-form').scrollIntoView({behavior:'smooth'});$('sku').focus({preventScroll:true});
}
function renderShop(data){
  reveal();const r=data.readiness;
  if($('payment-state'))$('payment-state').textContent='Payment mode: '+r.mode+'. '+(r.owner_pilot?'Owner sample checkout only. Public ordering is closed.':data.settings?.ordering_open&&r.database&&r.stripe&&r.webhook&&r.enabled&&r.mode==='live'?'Ordering is open.':'Ordering is closed until setup is complete.');
  if($('readiness'))$('readiness').replaceChildren(...[['database','Server database key'],['stripe','Stripe API key'],['webhook','Webhook signing secret'],['enabled','Server ordering switch']].map(([key,label])=>el('li',label+': '+(r[key]?'Present':'Missing'))));
  for(const id of ['settings-form','variant-form'])if($(id))for(const control of $(id).elements)control.disabled=!r.database;
  if($('settings-form')&&data.settings){
    $('shipping').value=(data.settings.shipping_minor/100).toFixed(2);$('fulfillment-note').value=data.settings.fulfillment_note;$('ordering-open').checked=data.settings.ordering_open;
  }
  if(!$('products'))return;
  catalogData=data;
  if(catalogList){catalogList.refresh();return;}
  const url=new URL(location.href);
  $('catalog-style').value=url.searchParams.get('style')||'';
  if(!$('catalog-style').value)$('catalog-style').value='';
  $('catalog-search').value=(url.searchParams.get('search')||'').slice(0,100);
  catalogList=localOwnerList({
    root:$('products'),form:$('catalog-filters'),summary:$('catalog-count'),
    noun:'variants',label:'Product pages',
    read:()=>({style:$('catalog-style').value,search:$('catalog-search').value.trim()}),
    reset:()=>{$('catalog-style').value='';$('catalog-search').value='';},
    defaults:{style:'',search:''},
    suffix:rows=>rows.filter(v=>v.active).length+' enabled.',
    rows:()=>{
    const term=$('catalog-search').value.trim().toLowerCase(),style=$('catalog-style').value;
    return catalogData.variants.filter(v=>(!style||garmentId(v)===Number(style))&&(!term||[v.sku,colorLabel(v.color_key),v.size_key,v.product_name].join(' ').toLowerCase().includes(term)));
    },
    render:rows=>{
    $('products').replaceChildren();
    if(!rows.length)$('products').append(el('p','No matching variants.'));
    for(const variant of rows){
      const card=el('article','');card.className='card';
      card.append(el('h3',(garmentFor(garmentId(variant))?.name||variant.product_name)+' · '+colorLabel(variant.color_key)+' · '+variant.size_key),el('p',variant.sku+' · '+money(variant.price_minor,variant.currency)+' · '+(variant.active?'Enabled':'Inactive')));
      if(variant.supplier_cost_minor!=null)card.append(el('p','Last checked supplier print cost: '+money(variant.supplier_cost_minor)+' (front and back, before shipping and tax). Live costs may change.'));
      const button=el('button','Edit product');button.className='secondary';button.disabled=!r.database;button.onclick=()=>edit(variant);card.append(button);$('products').append(card);
    }
    }
  });
  catalogList.refresh();
}
function orderReadError(error,retry){
  fail(error);
  // Until access is established, the pager and its retry button are hidden.
  if(!$('owner-content').hidden||[401,403].includes(error.status))return;
  const again=el('button','Retry loading orders');
  again.type='button';again.className='secondary';
  again.onclick=async()=>{
    again.disabled=true;
    if(await retry())document.querySelector('.owner-list-summary')?.focus();
  };
  $('status').append(' ',again);
}
function renderOrders(data){
  notify('');reveal();$('owner-orders').replaceChildren();
  for(const order of data.orders){
    const card=el('article','');card.className='card';
    card.append(el('h3','Order #'+order.order_number),el('p',[placedDate(order.created_at),money(order.total_minor,order.currency),order.order_items?.[0]?.occasion_name,order.payment_status.replaceAll('_',' '),order.fulfillment_status.replaceAll('_',' ')].filter(Boolean).join(' · ')));
    appendOrderAge(card,order);
    const link=el('a','Open in Fulfillment desk');link.href='/fulfillment.html?payment=all&production=all#'+order.id;link.className='secondary';card.append(link);$('owner-orders').append(card);
  }
}
let list;
function load(){return list?list.refresh():call(null,'view='+page).then(renderShop);}
async function action(button,body){
  button.disabled=true;try{requireWrites();await call(body);notify('Saved.');await load();}catch(error){fail(error);}finally{button.disabled=false;}
}
function init(){
  protectView(client);
  if(page==='orders')list=orderList({root:$('owner-orders'),onError:orderReadError,fetchPage:query=>{query.set('list','orders');return call(null,query.toString());},render:renderOrders});
  if($('settings-form'))$('settings-form').onsubmit=event=>{
    event.preventDefault();action(event.submitter,{action:'settings',shipping_minor:Math.round(Number($('shipping').value)*100),fulfillment_note:$('fulfillment-note').value,ordering_open:$('ordering-open').checked});
  };
  if($('variant-form')){
    $('variant-form').onsubmit=event=>{
      event.preventDefault();
      if($('active').checked&&($('supplier').value!=='Printful'||!/^\d+$/.test($('supplier-id').value)||Number($('supplier-id').value)<1)){
        fail(new Error('Active products need Printful and a numeric variant ID. You can also save this product as inactive.'));
        $($('supplier').value==='Printful'?'supplier-id':'supplier').focus();
        return;
      }
      const saved=catalogData?.variants.filter(v=>v.supplier_cost_minor!=null&&v.fulfillment_provider==='Printful'&&$('supplier').value==='Printful'&&
        v.provider_variant_id===$('supplier-id').value&&Number(v.provider_product_id)===Number($('product-style').value)&&
        v.color_key===$('color').value&&v.size_key===$('size').value).sort((a,b)=>(b.supplier_checked_at||'').localeCompare(a.supplier_checked_at||''))[0];
      const price=Math.round(Number($('price').value)*100);
      if(saved?.supplier_cost_minor!=null&&price<saved.supplier_cost_minor&&
        !confirm('The price of '+money(price)+' is below the recorded print cost of '+money(saved.supplier_cost_minor)+'. Save this price?'))return;
      action(event.submitter,{action:'variant',acknowledged_cost_minor:saved?.supplier_cost_minor??null,id:$('variant-id').value||null,sku:$('sku').value,product_name:$('product-name').value,color_key:$('color').value,size_key:$('size').value,price_minor:Math.round(Number($('price').value)*100),active:$('active').checked,fulfillment_provider:$('supplier').value,provider_variant_id:$('supplier-id').value,provider_product_id:Number($('product-style').value)});
    };
    $('new-product').onclick=clear;clear();
  }
  if($('refresh'))$('refresh').onclick=()=>load().catch(fail);
  load().catch(fail);
}
const destination=legacyDestination();if(destination)location.replace(destination);else init();
