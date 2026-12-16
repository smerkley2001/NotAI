import {protectView} from './private-view.js';
import {customerText,messageParagraph} from './customer-text.js';
import {mountProtections} from './owner-protections.js';
import {performancePanel} from './performance.js';
import {mountEmailOwner,mountUnsubscribe} from './customer-email-ui.js';
import {client,login,notify,requireWrites,writesEnabled} from './member.js';
import {mountOwnerMenu} from './owner-menu.js';
import {ownerPager} from './owner-list.js';
import {pageInfo} from './owner-list-state.js';
import {growthStatus} from './growth-client.js';
import {growthRequest,el} from './growth-ui.js';
import {garmentFor,colorLabel} from './garments.js';
import {centralDay} from './occasion-ordering.js';
const $=id=>document.getElementById(id),mode=document.body.dataset.page;
function btn(text,fn){const b=el('button',text,'secondary');b.type='button';b.onclick=fn;return b;}
async function gallery(){
 const host=$('story-results');let current=1,seq=0;
 async function load(page=1){
  const request=++seq;host.setAttribute('aria-busy','true');$('story-page').textContent='Loading stories…';
  try{
   if(!await growthStatus()){host.replaceChildren(el('p','The customer showcase is coming soon.','empty'));$('story-page').textContent='';return;}
   const data=await growthRequest('public-stories',{query:{page}});if(request!==seq)return;
   current=page;host.replaceChildren();
   for(const item of data.items){const card=el('article',undefined,'card story-card'),img=new Image();img.src='/api/growth?action=photo&id='+encodeURIComponent(item.id);img.alt='Customer-submitted shirt photo';img.loading='lazy';img.className='story-photo';card.append(img,el('h2',item.display_name||'A NotAI human'),messageParagraph(item.story));host.append(card);}
   if(!data.items.length)host.append(el('p','No approved stories yet. After receiving your shirt, you can submit your own photo and story from your order page.','empty'));
   $('story-page').textContent=data.count?'Showing '+((page-1)*12+1)+'–'+Math.min(page*12,data.count)+' of '+data.count+' stories':'';
   $('story-prev').hidden=page<=1;$('story-next').hidden=page*12>=data.count;
  }catch{if(request===seq){host.replaceChildren(el('p','Stories are temporarily unavailable.','message error'),btn('Try again',()=>load(page)));$('story-page').textContent='';}}
  finally{if(request===seq)host.setAttribute('aria-busy','false');}
 }
 $('story-prev').onclick=()=>load(current-1);$('story-next').onclick=()=>load(current+1);load();
}
function table(title,items,label=x=>x){
 const section=el('section',undefined,'card growth-breakdown');section.append(el('h3',title));
 const rows=Object.entries(items||{}).sort((a,b)=>b[1]-a[1]);
 if(!rows.length)section.append(el('p','No measured data yet.','meta'));
 else {const dl=el('dl',undefined,'cost-rows');for(const [k,n] of rows){const row=el('div');row.append(el('dt',label(k)),el('dd',String(n)));dl.append(row);}section.append(dl);}
 return section;
}
function reportPanel(data){
 const host=$('growth-report');host.replaceChildren();
 const denominator=data.sessions||0;
 const card=el('section',undefined,'card');card.append(el('h2','Measured shopping journey'),el('p','Opt-in browser sessions that began during the selected period (not unique people). Milestones can be skipped or reached later; this is not an all-visitor conversion rate.','meta'));
 const stages=[['Measured sessions',denominator],['Started designing',data.steps?.design_started||0],['Personalized',data.steps?.personalized||0],['Reviewed a shirt',data.steps?.reviewed||0],['Viewed checkout',data.steps?.checkout_view||0],['Opened secure payment',data.opened||0],['Payment confirmed',data.purchased||0]];
 for(const [label,count] of stages){const row=el('div',undefined,'funnel-row'),head=el('div');head.append(el('span',label),el('strong',count.toLocaleString()+(denominator?' · '+(100*count/denominator).toFixed(1)+'%':'')));const track=el('div',undefined,'funnel-track'),bar=el('div');bar.style.width=(denominator?Math.min(100,100*count/denominator):0)+'%';track.append(bar);row.append(head,track);card.append(row);}
 card.append(el('p','Confirmed orders linked to these sessions: '+(data.confirmed_orders||0)+'. Payment confirmation is derived from order records (including later refunds), not a success-page visit.','meta'),el('p','Starting points used: '+(data.steps?.idea_used||0)+' sessions · AI wording applied: '+(data.steps?.ai_used||0)+' · Occasion designs reviewed: '+(data.occasion_reviews||0),'meta'));host.append(card);
 const grid=el('div',undefined,'dashboard-grid');grid.append(table('Devices',data.devices),table('Acquisition sources',data.sources),table('Reviewed garment styles',data.styles,k=>garmentFor(k)?.name||k),table('Reviewed shirt colors',data.colors,colorLabel),table('Reviewed sizes',data.sizes));host.append(grid);
}
async function ownerPage(){
 protectView(client);
 const {data}=await client.auth.getSession();if(!data.session){login('/owner-growth.html');return;}
 const check=await client.from('shop_owners').select('auth_user_id').eq('auth_user_id',data.session.user.id).maybeSingle();
 if(check.error||!check.data){notify('Owner access required.',true);return;}
 mountOwnerMenu();$('growth-content').hidden=false;
 mountProtections($('shop-protections'));
 if(!await growthStatus()){notify('Growth tools are staged. They require the approved database migration and feature configuration. No data has been fabricated.');$('growth-content').querySelectorAll('form,select,button').forEach(x=>x.disabled=true);return;}
 const date=centralDay(),start=new Date(date+'T12:00:00Z');start.setUTCDate(start.getUTCDate()-29);$('report-from').value=start.toISOString().slice(0,10);$('report-to').value=date;
 async function performance(query,seq){
   const panel=$('performance-report');
   panel.setAttribute('aria-busy','true');panel.replaceChildren(el('p','Checking sales and costs…','meta'));
   try{
     const {data,error}=await client.rpc('shopping_performance',{p_from:query.from,p_to:query.to,p_source:query.source||null,p_device:query.device||null});
     if(seq!==reportSeq)return;
     if(error||!data?.shop)throw Error();
     performancePanel(panel,data,Boolean(query.source||query.device));
   }catch{
     if(seq===reportSeq)panel.replaceChildren(el('p','Sales and cost details are unavailable for this period.','meta'),btn('Retry sales report',loadReport));
   }finally{if(seq===reportSeq)panel.removeAttribute('aria-busy');}
 }
 let reportSeq=0,reportTimer;async function loadReport(){
  const seq=++reportSeq,host=$('growth-report');host.setAttribute('aria-busy','true');
  try{const query={from:$('report-from').value,to:$('report-to').value,device:$('report-device').value,source:$('report-source').value};performance(query,seq);const data=await growthRequest('report',{auth:true,query});if(seq===reportSeq)reportPanel(data);}
  catch(e){if(seq===reportSeq)host.replaceChildren(el('p',e.message,'message error'),btn('Retry',loadReport));}
  finally{if(seq===reportSeq)host.setAttribute('aria-busy','false');}
 }
 $('report-form').onchange=()=>{clearTimeout(reportTimer);reportTimer=setTimeout(loadReport,150);};$('report-form').onsubmit=e=>{e.preventDefault();loadReport();};loadReport();
 let page=1,seq=0,photoUrls=[];
 const results=$('moderation-results'),pager=ownerPager({root:results,noun:'stories',label:'Story pages',onPage:p=>{page=p;loadModeration(true);}});
 async function loadModeration(focus=false){
  const request=++seq;pager.pending();for(const url of photoUrls)URL.revokeObjectURL(url);photoUrls=[];
  try{
   const data=await growthRequest('moderation',{auth:true,query:{state:$('moderation-state').value,page}});if(request!==seq)return;
   const info=pageInfo(data.count,page);if(info.page!==page){page=info.page;return loadModeration(focus);}
   results.replaceChildren();
   for(const item of data.items){
    const c=el('article',undefined,'card moderation-card');c.append(el('h3',item.display_name||'Anonymous customer'),el('p',item.state+' · '+new Date(item.submitted_at).toLocaleDateString(),'meta'),messageParagraph(item.story||'Content withdrawn.'));
    const detail=el('a','View order','secondary');detail.href='/fulfillment.html?payment=all&production=all#'+encodeURIComponent(item.order_id);c.append(detail);
    const pending=item.state==='pending',status=el('p',undefined,'meta');
    status.setAttribute('role','status');
    let receipt=null,approve,ack;
    if(item.state!=='withdrawn'){
     const photo=btn('Inspect submitted photo',async()=>{
      photo.disabled=true;status.textContent='Loading the submitted photo…';
      let url;
      try{
       const result=await growthRequest('photo',{auth:true,query:{id:item.id,version:item.version},photo:true});
       if(request!==seq||!c.isConnected)return;
       const img=new Image();img.alt='Private customer submission for moderation';img.className='story-photo';
       url=URL.createObjectURL(result.image);img.src=url;
       await img.decode();
       if(request!==seq||!c.isConnected)return;
       if(pending&&(!result.receipt||!item.consent_at))throw Error('Review unavailable');
       photoUrls.push(url);url=null;photo.replaceWith(img);status.textContent='';
       img.tabIndex=-1;img.focus({preventScroll:true});img.scrollIntoView({block:'nearest'});
       if(pending){receipt=result.receipt;ack.disabled=false;}
      }catch{
       status.textContent='Could not load the current photo. Retry or refresh the list if the story changed.';
       photo.disabled=false;
      }finally{if(url)URL.revokeObjectURL(url);}
     });
     c.append(photo,status);
    }
    if(pending||item.state==='published'){
     if(pending){
      const consent=el('label',undefined,'check');
      ack=el('input');ack.type='checkbox';ack.disabled=true;
      consent.append(ack,el('span','I reviewed this photo and story and verified consent for public display.'));
      c.append(el('p',item.consent_at?'Consent recorded '+new Date(item.consent_at).toLocaleDateString()+'.':'Consent unavailable.','meta'),consent);
      ack.onchange=()=>{approve.disabled=!receipt||!ack.checked;};
     }
     const note=el('textarea');note.maxLength=300;note.placeholder='Optional note for this customer';
     const label=el('label','Moderation note (visible to the customer)');label.append(note);c.append(label);
     const actions=el('div',undefined,'card-actions');
     for(const state of pending?['published','rejected']:['rejected']){
      const publish=state==='published';
      const b=btn(publish?'Approve & publish':pending?'Decline':'Unpublish',async()=>{
       if(request!==seq||publish&&(!receipt||!ack.checked))return;
       if(!confirm(publish?'Publish this photo and story in the public gallery?':'Remove or decline this submission?'))return;
       const controls=[...c.querySelectorAll('button:enabled,textarea:enabled,input:enabled')];
       for(const control of controls)control.disabled=true;
       try{
        requireWrites();
        await growthRequest('moderate',{auth:true,body:{id:item.id,version:item.version,state,note:customerText('review',note.value),...(publish?{photo_review:receipt}:{})}});
        notify('Moderation saved.');loadModeration();
       }catch(e){status.textContent=e.message;for(const control of controls)control.disabled=false;}
      });
      if(publish){approve=b;approve.disabled=true;}
      actions.append(b);
     }c.append(actions);
    }
    results.append(c);
   }pager.update(info,{focus});
  }catch(e){if(request===seq){notify(e.message,true);pager.error(()=>loadModeration());}}
 }
 $('moderation-state').onchange=()=>{page=1;loadModeration();};loadModeration();mountEmailOwner($('customer-mail-summary'),client,writesEnabled);window.addEventListener('pagehide',()=>photoUrls.forEach(URL.revokeObjectURL));
}
if(mode==='stories')gallery();else if(mode==='owner-growth')ownerPage().catch(e=>notify(e.message,true));else if(mode==='email-preferences')mountUnsubscribe();
