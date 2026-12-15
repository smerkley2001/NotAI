import {customerText,messageParagraph} from './customer-text.js';
import {client,requireWrites} from './member.js';
import {money} from './design-model.js';
import {growthStatus} from './growth-client.js';
export const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export async function growthRequest(action,{query={},body,auth=false,photo=false}={}){
 const q=new URLSearchParams({action,...query}),headers={};
 let userId=null;
 if(auth){const {data}=await client.auth.getSession();if(!data.session)throw Error('Sign in to continue.');headers.Authorization='Bearer '+data.session.access_token;userId=data.session.user.id;}
 if(body!==undefined){requireWrites();headers['Content-Type']='application/json';}
 const response=await fetch('/api/growth?'+q,{method:body===undefined?'GET':'POST',headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 if(auth){const {data}=await client.auth.getSession();if(data.session?.user.id!==userId)throw Error('Your account changed. Refresh this page.');}
 if(!response.ok){let detail;try{detail=(await response.json()).error;}catch{}throw Error(detail||'This feature is temporarily unavailable.');}
 if(photo)return {image:await response.blob(),receipt:response.headers.get('X-Photo-Review')};
 return response.json();
}
function stat(label,value){const node=el('div',undefined,'impact-stat');node.append(el('span',label),el('strong',String(value)));return node;}
export async function mountImpact(host){
 if(!await growthStatus())return false;
 const card=el('section',undefined,'card network-card impact-card');card.append(el('h2','Your human impact'),el('p','Loading your summary…','meta'));host.prepend(card);
 try{
  const d=await growthRequest('impact',{auth:true});card.replaceChildren(el('h2','Your human impact'));
  const grid=el('div',undefined,'impact-grid');grid.append(stat('Directly inspired',d.direct),stat('Connections visible (3 levels)',d.connections),stat('Measured scan sessions · 90 days',d.scans_90d));
  for(const c of d.credits||[]){grid.append(stat('Referral credit earned · net',money(c.earned,c.currency)),stat('Available store credit',money(c.balance,c.currency)));}
  card.append(grid,el('p','Scan counts include opt-in measured sessions only, deduplicated by shirt and day. They do not reveal who scanned or where. Network counts follow existing visibility settings.','meta'));
  const a=el('a','View my credits','secondary');a.href='/credits.html';card.append(a);
 }catch{card.replaceChildren(el('h2','Your human impact'),el('p','The summary is temporarily unavailable. Your existing network and credits are unchanged.','meta'));}
 return true;
}
async function photoData(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10000000)throw Error('Choose a JPEG, PNG or WebP under 10 MB.');
 const image=await createImageBitmap(file,{imageOrientation:'from-image'});
 try{
  if(Math.min(image.width,image.height)<160||image.width*image.height>25000000)throw Error('Choose a clear photo, at least 160 pixels on each side and under 25 megapixels.');
  for(const max of [720,640,512,400]){
   const scale=Math.min(1,max/Math.max(image.width,image.height)),w=Math.round(image.width*scale),h=Math.round(image.height*scale);
   if(Math.min(w,h)<160)break;
   const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);
   const data=c.toDataURL('image/png');if(data.length<650000)return data;
  }
  throw Error('This photo is too detailed or narrow. Try a smaller image or a closer crop.');
 }finally{image.close();}
}
function labeled(label,input){const wrap=el('label',label);wrap.append(input);return wrap;}
export async function mountShowcase(host,orderId){
 if(!await growthStatus())return;
 const panel=el('section',undefined,'card showcase-panel');panel.id='share-your-story';panel.append(el('h2','Real Humans. Real Stories.'),el('p','Checking your story eligibility…','meta'));host.append(panel);
 let current=null,eligible=false,localPhoto=null,seq=0;
 function render(){
  panel.replaceChildren(el('h2','Real Humans. Real Stories.'),el('p','Share what your personalized shirt means to you. Public display is optional and every submission is reviewed.'));
  const status=el('p',undefined,'meta');status.setAttribute('role','status');panel.append(status);
  if(current&&!['withdrawn','rejected'].includes(current.state)){
   panel.append(el('p',current.state==='published'?'Your story is published.':'Your story is awaiting review.'),messageParagraph(current.story));
   if(current.state==='published'&&current.review_note)panel.append(el('p','A note from the shop','meta'),messageParagraph(current.review_note));
   const withdraw=el('button','Withdraw my story','secondary');withdraw.type='button';withdraw.onclick=async()=>{
    if(!confirm('Remove this story and photo from the showcase?'))return;withdraw.disabled=true;
    try{current=(await growthRequest('withdraw-story',{auth:true,body:{id:current.id,version:current.version}})).item;render();}catch(e){status.textContent=e.message;withdraw.disabled=false;}
   };panel.append(withdraw);return;
  }
  if(current?.state==='rejected'){
   panel.append(el('p','Your previous submission is not public.'+(current.review_note?' '+current.review_note:'')));
   const erase=el('button','Delete my declined photo and story','secondary');erase.type='button';erase.onclick=async()=>{if(!confirm('Permanently remove your declined photo and story?'))return;erase.disabled=true;try{current=(await growthRequest('withdraw-story',{auth:true,body:{id:current.id,version:current.version}})).item;render();}catch(e){status.textContent=e.message;erase.disabled=false;}};panel.append(erase);
  }
  if(!eligible){panel.append(el('p','A delivered, paid order is needed before sharing a customer story.','meta'));return;}
  const form=el('form'),name=el('input'),story=el('textarea'),photo=el('input'),preview=el('img'),check=el('input'),submit=el('button','Submit for review','primary');
  name.maxLength=60;name.placeholder='Optional public name or alias';story.maxLength=600;story.required=true;story.rows=4;photo.type='file';photo.accept='image/jpeg,image/png,image/webp';photo.required=true;
  preview.hidden=true;preview.alt='Your selected photo';preview.className='story-photo';check.type='checkbox';check.required=true;submit.type='submit';
  const consent=el('label',undefined,'check');consent.append(check,el('span','I am 18 or older, have permission from every identifiable person in the photo, and agree to public display of this photo, alias and story if approved. I can withdraw it anytime.'));
  form.append(labeled('Public name (optional)',name),labeled('Your story',story),labeled('Photo',photo),preview,consent,el('p','Avoid private addresses, names of other people and visible QR codes you do not want shared. Photo metadata is removed.','meta'),submit);panel.append(form);
  photo.onchange=async()=>{const id=++seq;localPhoto=null;preview.hidden=true;submit.disabled=true;try{const data=await photoData(photo.files[0]);if(id!==seq)return;localPhoto=data;preview.src=data;preview.hidden=false;status.textContent='Photo ready for review.';}catch(e){if(id===seq)status.textContent=e.message;}finally{if(id===seq)submit.disabled=false;}};
  form.onsubmit=async e=>{e.preventDefault();if(!localPhoto){status.textContent='Choose a valid photo first.';return;}submit.disabled=true;status.textContent='Submitting for review…';try{current=(await growthRequest('submit-story',{auth:true,body:{order_id:orderId,display_name:customerText('alias',name.value),story:customerText('story',story.value),photo:localPhoto,consent:check.checked}})).item;localPhoto=null;render();}catch(error){status.textContent=error.message;submit.disabled=false;}};
 }
 try{const r=await growthRequest('my-story',{auth:true,query:{order:orderId}});current=r.item;eligible=r.eligible;if(!eligible&&!current){panel.remove();return;}render();}catch{panel.replaceChildren(el('h2','Real Humans. Real Stories.'),el('p','Story submissions are temporarily unavailable.','meta'));}
 if(location.hash==='#share-your-story'&&panel.isConnected)panel.scrollIntoView({block:'start'});
 window.addEventListener('pagehide',()=>{localPhoto=null;seq++;});
}
