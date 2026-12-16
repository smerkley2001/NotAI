import {customerText} from './customer-text.js';
import {shirtSizes,uuidPattern} from './design-model.js';
import {garments} from './garments.js';

export function validateProfile({full_name,handle,network_visibility}) {
 const name=customerText('profile',full_name);
 if(handle!=null&&typeof handle!=='string')throw new Error('Enter a valid handle.');
 const username=(handle??'').trim().toLowerCase();
 if(username && !/^[a-z0-9_]{3,30}$/.test(username)) throw new Error('Your handle needs 3–30 letters, numbers, or underscores.');
 if(!['private','public'].includes(network_visibility)) throw new Error('Choose a privacy setting.');
 if(network_visibility==='public'&&!username) throw new Error('Choose a handle before making your network profile public.');
 return {full_name:name,handle:username||null,network_visibility};
}
export function giftPath(value){
 return typeof value==='string'&&/^\/gift\/[a-f0-9]{32}$/.test(value)?value:null;
}

export function safeNext(value) {
 if(giftPath(value))return value;
 if(typeof value==='string'&&/^\/fulfillment\.html\?payment=all&production=all#[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value))return value;
 if(typeof value==='string'&&/^\/index\.html\?[^#\\]{1,220}$/.test(value)){
   const query=new URLSearchParams(value.slice(value.indexOf('?')+1));
   if(!(query.has('gift')&&query.has('surprise'))&&
      (uuidPattern.test(query.get('design')||'')||query.size===1&&(query.has('gift')||query.has('surprise')))&&[...query].every(([k,v])=>
     query.getAll(k).length===1&&((['design','revision'].includes(k)&&uuidPattern.test(v))||
     (k==='surprise'&&v==='1')||(k==='gift'&&/^[a-f0-9]{32}$/.test(v))||
     (k==='size'&&shirtSizes.includes(v))||(k==='style'&&garments.some(g=>String(g.id)===v)))))
     return '/index.html?'+query;
 }
 if(typeof value==='string'&&/^\/order\.html\?id=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:#shipments|#share-your-story)?$/i.test(value))return value;
 if(typeof value==='string'&&/^\/finance-entry\.html(?:\?order=[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?$/.test(value))return value;
 if(typeof value==='string'&&/^\/(?:proof|checkout)\.html\?[^#\\]{1,260}$/.test(value)){
   const path=new URL(value,'https://www.notaijusti.com');
   const allowed = {
     revision: v => uuidPattern.test(v),
     variant: v => uuidPattern.test(v),
     surprise: v => v==='1'&&!params.has('gift')&&!params.has('replaces'),
     replaces: v => path.pathname==='/checkout.html'&&uuidPattern.test(v)&&params.has('variant'),
     reorder: v => path.pathname==='/checkout.html'&&uuidPattern.test(v)&&params.size===4&&params.has('size')&&params.has('style'),
     size: v => shirtSizes.includes(v),
     style: v => garments.some(garment => String(garment.id) === v),
     gift: v => /^[a-f0-9]{32}$/.test(v),
     credit: v => v === 'true' || v === 'false',
     quantity: v => /^(?:[1-9]|10)$/.test(v)
   };
   const params = path.searchParams;
   if(allowed.revision(params.get('revision')) && [...params].every(([key,value]) =>
     Object.hasOwn(allowed,key) && allowed[key](value) && params.getAll(key).length===1))
     return path.pathname+path.search;
 }
 // Only explicitly allowed account pages can be a post-login destination.
 return ['/', '/index.html', '/account.html','/designs.html','/orders.html','/credits.html','/network.html','/gifts.html','/shares.html','/owner.html','/owner-orders.html','/owner-products.html','/owner-shipping.html','/owner-payments.html','/owner-access.html','/owner-occasions.html','/owner-growth.html','/finances.html','/fulfillment.html','/wearer.html'].includes(value) ? value : '/account.html';
}
export function validatePassword(password,confirmation) {
 if(password.length<12) throw new Error('Use at least 12 characters for your password.');
 if(password!==confirmation) throw new Error('Your passwords do not match.');
 return password;
}
