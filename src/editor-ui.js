import {measure} from './growth-client.js';
import {blankImage} from './garments.js';
import {client} from './member.js';
import {shoppingHelp} from './shopping-help.js';
const $=id=>document.getElementById(id);
const stage=document.querySelector('.stage'),tee=document.querySelector('.tee');
let personalPhoto=null,photoVersion=0,photoLoading=false;
const signature=()=>JSON.stringify({design:window.notaiDesigner.read(),style:window.notaiDesigner.productId?.(),photo:photoVersion});
async function previewBase(color,style){
  const source=blankImage(color,'front',style);
  if(!source.startsWith('data:image/svg+xml'))return imageToDataURL(source);
  // The local illustration is vector art. The image service needs a raster image.
  const image=new Image();
  image.src=source;
  await image.decode();
  const canvas=document.createElement('canvas');
  canvas.width=image.naturalWidth;
  canvas.height=image.naturalHeight;
  canvas.getContext('2d').drawImage(image,0,0);
  return canvas.toDataURL('image/png');
}
let generatedFor=null,pending=false,generation=0;
function mode(ai){const available=generatedFor===signature();const show=ai&&(pending||available);$('aiResult').hidden=!show;tee.hidden=show;$('designView').setAttribute('aria-pressed',String(!show));$('aiView').setAttribute('aria-pressed',String(show));$('preview-kind').textContent=show?(pending?'Creating AI preview':'AI illustration'):'Live design';document.getElementById('mockup-tools').hidden=show;$('mockup-caption').hidden=show;}
function counts(){$('word-count').textContent=`First line ${Array.from($('l1').value).length}/32 · Second line ${Array.from($('l2').value).length}/32`;}
$('designView').onclick=()=>mode(false);$('aiView').onclick=()=>mode(true);
for(const id of ['frontBtn','backBtn'])$(id).addEventListener('click',()=>mode(false));
window.addEventListener('notai:design-changed',()=>{counts();if(generatedFor&&generatedFor!==signature()){generatedFor=null;$('download-preview').hidden=true;$('download-preview').removeAttribute('href');$('aiImage').hidden=true;$('aiImage').removeAttribute('src');$('aiView').disabled=!pending;$('aiStatus').textContent='Your design changed. Generate a new AI preview to see this version.';mode(false);}else if(pending){mode(false);$('aiStatus').textContent='You can keep editing. A preview will appear only if it matches your current design.';}});
$('aiPreviewBtn').onclick=async()=>{if(pending||photoLoading)return;if(personalPhoto&&!$('photo-consent').checked){$('photo-status').textContent='Confirm your consent before creating a photo preview.';$('personal-preview').open=true;return;}const beforeLogin=signature();const session=await client.auth.getSession();if(photoLoading||pending||signature()!==beforeLogin||(personalPhoto&&!$('photo-consent').checked))return;if(!session.data.session||session.data.session.user?.is_anonymous){const kept=rememberDesign();$('aiStatus').textContent=kept?'Sign in and complete your profile to generate image previews. Your draft is kept in this tab.':'Keep this tab open and sign in in another tab. Leaving now will lose your edits.';$('preview-signin').hidden=false;$('personal-preview').open=true;return;}if(generatedFor===signature()){mode(true);return;}const design=window.notaiDesigner.read(),requestSignature=signature(),id=++generation;pending=true;$('aiPreviewBtn').disabled=true;$('aiPreviewBtn').textContent='Creating your preview…';$('aiView').disabled=false;$('aiProgress').hidden=false;$('aiImage').hidden=true;$('aiStatus').textContent='Creating an AI illustration of this design. You can switch back to Design view anytime.';mode(true);stage.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),180000);
try{const artworkDataUrl=await window.notaiDesigner.artworkPng();const baseImageDataUrl=personalPhoto?null:await previewBase(design.shirt,window.notaiDesigner.productId?.());if(signature()!==requestSignature||(personalPhoto&&!$('photo-consent').checked))throw new Error('design_changed');const r=await fetch('/api/generate-preview',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session.data.session.access_token},signal:controller.signal,body:JSON.stringify({baseImageDataUrl,personalPhotoDataUrl:personalPhoto,photoConsent:personalPhoto?$('photo-consent').checked:undefined,artworkDataUrl,shirtColor:design.shirt,line1:design.line1,line2:design.line2,font:design.font,accent:design.accent,symbol:design.symbol})});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(r.status===401?'sign_in':r.status===429?(data.reason==='daily_limit'?'daily_limit':'rate_limit'):'unavailable');if(signature()!==requestSignature||id!==generation)throw new Error('design_changed');if(typeof data.image!=='string'||(!data.image.startsWith('data:image/')&&!data.image.startsWith('https://')))throw new Error('unavailable');$('aiImage').src=data.image;await $('aiImage').decode();if(signature()!==requestSignature)throw new Error('design_changed');generatedFor=requestSignature;measure('ai_used');$('aiImage').hidden=false;$('download-preview').href=data.image;$('download-preview').hidden=false;$('aiStatus').textContent='Your AI illustration is ready. Switch between the views to compare. Your saved design remains the print reference.';pending=false;mode(true);
}catch(e){generatedFor=null;$('download-preview').hidden=true;pending=false;mode(false);$('aiStatus').textContent=e.message==='design_changed'?'Your design changed while the preview was being made. Generate a new preview when you are ready.':e.message==='sign_in'?'Please sign in again to create a preview. Your design is safe.':e.message==='daily_limit'?'AI previews have reached today’s shop limit. You can still design and order your shirt.':e.message==='rate_limit'?'Complete your profile first, or try again later. Each account has three image-preview attempts per 24 hours; previews may also be busy.':e.name==='AbortError'?'The preview took too long. You can try again; your design is safe.':'AI preview is temporarily unavailable. You can keep designing and saving your shirt, then try again later.';}
finally{clearTimeout(timeout);pending=false;$('aiProgress').hidden=true;$('aiView').disabled=generatedFor!==signature();$('aiPreviewBtn').disabled=photoLoading;$('aiPreviewBtn').textContent=generatedFor?'View my AI preview ↗':personalPhoto?'See me in this shirt ↗':'See a realistic AI preview ↗';}};
counts();mode(false);

function rememberDesign(){return window.notaiDesigner.rememberDraft();}
function resetReference(){photoVersion++;generatedFor=null;$('aiImage').hidden=true;$('aiImage').removeAttribute('src');$('download-preview').hidden=true;$('download-preview').removeAttribute('href');$('aiView').disabled=!pending;mode(false);$('aiPreviewBtn').textContent=personalPhoto?'See me in this shirt ↗':'See a realistic AI preview ↗';}
function clearPhoto(){
  personalPhoto=null;
  photoLoading=false;
  $('photo-thumb').removeAttribute('src');
  $('photo-selected').hidden=true;
  $('photo-consent').checked=false;
  $('photo-consent').disabled=true;
  $('aiPreviewBtn').disabled=pending;
  resetReference();
}
$('photo-consent').disabled=true;
$('personal-photo').onchange=async()=>{
  const file=$('personal-photo').files[0];
  if(!file)return;
  $('personal-photo').value='';
  clearPhoto();
  const version=photoVersion;
  photoLoading=true;
  $('aiPreviewBtn').disabled=true;
  $('photo-status').textContent='Preparing your photo privately in this browser…';
  let bitmap;
  try{
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15000000)throw new Error('Choose a JPEG, PNG or WebP photo smaller than 15 MB.');
    bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
    if(version!==photoVersion)return;
    if(bitmap.width<200||bitmap.height<200||bitmap.width*bitmap.height>30000000)throw new Error('Choose a clear photo at least 200 pixels on each side and under 30 megapixels.');
    const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    const context=canvas.getContext('2d');
    context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(bitmap,0,0,canvas.width,canvas.height);
    let compressed=canvas.toDataURL('image/jpeg',.85);
    if(compressed.length>750000)compressed=canvas.toDataURL('image/jpeg',.65);
    if(compressed.length>750000)throw new Error('This photo is still too large. Try a simpler or smaller image.');
    personalPhoto=compressed;
    $('photo-thumb').src=compressed;
    $('photo-selected').hidden=false;
    $('photo-consent').disabled=false;
    photoLoading=false;
    resetReference();
    $('photo-status').textContent='Photo ready. Confirm consent, then choose See me in this shirt. Nothing has been uploaded yet.';
  }catch(e){
    if(version===photoVersion)$('photo-status').textContent='No photo selected. '+(e instanceof DOMException?'Choose a readable photo.':e.message);
  }finally{
    bitmap?.close();
    if(version===photoVersion)photoLoading=false;
    $('aiPreviewBtn').disabled=pending||photoLoading;
  }
};
$('remove-photo').onclick=()=>{clearPhoto();$('photo-status').textContent='Photo removed.';};
$('preview-signin').onclick=event=>{if(!rememberDesign()){event.currentTarget.target='_blank';event.currentTarget.rel='noopener';}};
client.auth.getSession().then(({data})=>{$('preview-signin').hidden=Boolean(data.session&&!data.session.user?.is_anonymous);});

window.addEventListener('pagehide',()=>{clearPhoto();$('photo-status').textContent='';});

// The compact mobile preview remains within the editing panel, so it never
// covers the checkout button or changes the user's scroll position.
const narrow=matchMedia('(max-width:800px)'),compact=$('mobile-preview'),expanded=$('expanded-preview');
let mini=null,large=null,largeSide='front',scheduled=false;
function updateCompact(){
  scheduled=false;
  if(!narrow.matches&&!expanded.open){compact.hidden=true;return;}
  compact.hidden=!narrow.matches;
  const d=window.notaiDesigner.previewDesign(),artSrc=$('canonical-art').getAttribute('src');
  const opts={side:'front',artSrc};
  if(!mini){mini=window.notaiDesigner.createMockup(d,opts);$('mobile-preview-image').append(mini);}
  else window.notaiDesigner.updateMockup(mini,d,opts);
  $('mobile-choice').textContent=$('preview-choice').textContent;
  $('mobile-price').textContent=$('preview-price').textContent;
  if(expanded.open){
    const settings={side:largeSide,...(largeSide==='front'?{artSrc}:{})};
    if(!large){large=window.notaiDesigner.createMockup(d,settings);$('expanded-image').append(large);}
    else window.notaiDesigner.updateMockup(large,d,settings);
  }
}
function queueCompact(){if(scheduled)return;scheduled=true;queueMicrotask(updateCompact);}
window.addEventListener('notai:design-changed',queueCompact);
window.addEventListener('notai:choice-changed',queueCompact);
narrow.addEventListener('change',queueCompact);
$('expand-preview').onclick=()=>{largeSide='front';$('expanded-front').setAttribute('aria-pressed','true');$('expanded-back').setAttribute('aria-pressed','false');expanded.showModal();updateCompact();};
for(const side of ['front','back'])$('expanded-'+side).onclick=()=>{
  largeSide=side;for(const value of ['front','back'])$('expanded-'+value).setAttribute('aria-pressed',String(value===side));updateCompact();
};
$('close-expanded').onclick=$('expanded-return').onclick=()=>expanded.close();
expanded.addEventListener('close',()=>{$('expand-preview').focus({preventScroll:true});});
queueCompact();
const steps=[...document.querySelectorAll('.editor-steps a')];
function activateStep(index){for(const a of steps){if(Number(a.dataset.step)===index)a.setAttribute('aria-current','step');else a.removeAttribute('aria-current');}}
for(const a of steps)a.addEventListener('click',()=>activateStep(Number(a.dataset.step)));
$('edit-controls').addEventListener('focusin',e=>{if(e.target.closest('#review-controls'))activateStep(3);else if(e.target.closest('#style-controls'))activateStep(2);else if(e.target.closest('#personalize-controls'))activateStep(1);});
$('shopping-help').append(shoppingHelp(null,{
  sizeGuideAction:()=>document.querySelector('#style-controls a[href^="/sizes.html"]')?.click(),
  onStatus:shop=>{
    const included=shop?.ordering_open===true&&shop.shipping_minor===0;
    for(const note of document.querySelectorAll('.shipping-included'))note.hidden=!included;
  }
}));
$('review-shirt').addEventListener('click',()=>{if($('shirt-review').open)activateStep(3);});

let progressFrame=0;
window.addEventListener('scroll',()=>{
  if(progressFrame)return;
  progressFrame=requestAnimationFrame(()=>{
    progressFrame=0;
    if($('shirt-review').open||expanded.open)return;
    const panel=$('edit-controls').getBoundingClientRect(),marker=narrow.matches?compact.offsetHeight+16:80;
    if(panel.top>marker||panel.bottom<marker)return;
    const review=$('review-controls').getBoundingClientRect(),style=$('style-controls').getBoundingClientRect();
    activateStep(review.top<=marker?3:style.top<=marker?2:1);
  });
},{passive:true});
