import {ownerPager,autoFilters} from './owner-list.js';
import {client} from './member.js';
import {defaults,paymentChoices,productionChoices,pageSize,orderNumber,validOrderDate,orderAge,orderDateRanges} from './order-filters.js';

const paidDate=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'});
function showAge(time){
  const value=orderAge({paid_at:time.dateTime,payment_status:time.dataset.payment,fulfillment_status:time.dataset.stage});
  if(!value)return;
  time.textContent='Paid '+value.age+' ago'+(value.attention?' · Check status':'');
  time.classList.toggle('attention',value.attention);
  time.title='Payment confirmed '+paidDate.format(new Date(time.dateTime))+'. Highlighted after '+(value.threshold===24?'24 hours awaiting production.':'7 days with fulfillment still open.');
}
export function appendOrderAge(card,order){
  if(!orderAge(order))return;
  const time=document.createElement('time');time.className='order-age';
  time.dateTime=order.paid_at;time.dataset.stage=order.fulfillment_status;time.dataset.payment=order.payment_status;
  showAge(time);card.append(time);
}
export function orderList({desk=false,root,fetchPage,render,onError,canRollDates=()=>true}){
  const initial={...defaults(desk),range:''};
  const url=new URL(location.href);
  let state={...initial};
  for(const key of Object.keys(state))if(url.searchParams.has(key))state[key]=url.searchParams.get(key);
  state.number=String(orderNumber(state.number)||'');
  if(!Object.hasOwn(paymentChoices,state.payment))state.payment=initial.payment;
  if(!Object.hasOwn(productionChoices,state.production))state.production=initial.production;
  if(!/^[1-9]\d{0,7}$/.test(state.page))state.page=1;
  for(const k of ['from','to'])if(!validOrderDate(state[k]))state[k]='';
  if(state.from&&state.to&&state.from>state.to)state.to='';
  let preset=orderDateRanges().find(r=>r.key===state.range)?.key||'';
  state.range=preset;
  let version=0;
  const form=document.createElement('form');
  form.className='owner-filters';
  form.setAttribute('aria-label','Filter orders');
  form.innerHTML='<label>Find order by number <input name="number" type="text" inputmode="numeric" placeholder="#1234" autocomplete="off" aria-describedby="lookup-hint"></label><label>From date <input type="date" min="2000-01-01" max="2100-01-01" name="from"></label><label>Through date <input type="date" min="2000-01-01" max="2100-01-01" name="to"></label><label>Payment <select name="payment" aria-label="Payment status"></select></label><label>Production <select name="production" aria-label="Production status"></select></label><label>Occasion <select name="occasion"><option value="">All occasions</option></select></label>';
  for(const [name,choices] of Object.entries({payment:paymentChoices,production:productionChoices})){
    for(const [value,label] of Object.entries(choices))form.elements[name].add(new Option(label,value));
  }
  async function fillOccasions(){
    const {data}=await client.auth.getSession();
    if(!data.session)return;
    const response=await fetch('/api/owner?list=occasions',{headers:{Authorization:'Bearer '+data.session.access_token}});
    if(!response.ok)return;
    const {occasions}=await response.json();
    const selected=form.elements.occasion.value;
    form.elements.occasion.replaceChildren(new Option('All occasions',''));
    for(const item of occasions||[])form.elements.occasion.add(new Option(item.name,item.id));
    if(selected&&![...form.elements.occasion.options].some(o=>o.value===selected))form.elements.occasion.add(new Option('Selected occasion',selected));
    form.elements.occasion.value=selected;
  }
  root.before(form);
  const summary=document.createElement('p');
  const paging=ownerPager({root,summary,noun:'orders',label:'Order pages',
    onPage:page=>load({...state,page},{navigate:true,focus:true})});
  const controls=form.elements,lookup=controls.number;
  const filters=['from','to','payment','production','occasion'];
  for(const k of ['number','from','to','payment','production'])controls[k].value=state[k];
  if(state.occasion)form.elements.occasion.add(new Option('Selected occasion',state.occasion));
  form.elements.occasion.value=state.occasion;
  fillOccasions().catch(()=>{});
  function query(values){
    const q=new URLSearchParams();
    for(const k of Object.keys(initial))if(String(values[k])!==String(initial[k]))q.set(k,values[k]);
    return q;
  }
  const anchor=desk&&/^#[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(location.hash)?location.hash.slice(1):'';
  let locate=anchor;
  function rollDates(){
    if(!preset||document.hidden||lookup.value.trim()||!form.isConnected)return;
    const range=orderDateRanges().find(r=>r.key===preset);
    if(range.from===controls.from.value&&range.to===controls.to.value)return;
    if(!canRollDates()){
      hint.textContent='The date changed. Your current results will stay here while you finish this review or entry.';
      return;
    }
    sync();
    load({...state,range:preset,page:1});
  }
  setInterval(()=>{
    root.querySelectorAll('time.order-age').forEach(showAge);
    rollDates();
  },60000);
  document.addEventListener('visibilitychange',rollDates);
  window.addEventListener('pageshow',rollDates);
  window.addEventListener('focus',rollDates);
  async function load(next=state,{full=false,navigate=false,focus=false}={}){
    const seq=++version;
    if(next.range){
      const range=orderDateRanges().find(r=>r.key===next.range);
      if(range){
        controls.from.value=range.from;controls.to.value=range.to;
        next={...next,from:range.from,to:range.to};
      }
    }
    state={...next};
    paging.pending();
    const q=next.number?new URLSearchParams({number:next.number}):query(next);
    q.delete('range'); // The API receives resolved dates. Only the bookmark needs the preset.
    if(locate&&!navigate)q.set('focus',locate);
    try{
      const data=await fetchPage(q,full);
      if(seq!==version||!root.isConnected)return false;
      render(data);
      const info=data.pagination||{total:data.orders.length,page:1,pages:1,page_size:pageSize};
      state={...next,page:info.page};
      const focusNote=data.focus_missing?'The linked order is outside this view. ':'';
      const exact=next.number?(info.total?'Showing order #'+next.number+'.':'No order found for #'+next.number+'.'):'';
      paging.update(info,{prefix:focusNote,suffix:'Dates are in U.S. Central time.',focus});
      if(exact)summary.textContent=exact;
      const current=new URL(location.href);
      for(const k of Object.keys(initial))current.searchParams.delete(k);
      for(const [k,v] of query(state))current.searchParams.set(k,v);
      if(navigate&&desk)current.hash='';
      history.replaceState(history.state,'',current);
      if(!navigate&&locate)document.getElementById(locate)?.scrollIntoView();
      locate='';
      return true;
    }catch(error){
      if(seq===version&&root.isConnected){
        const retry=()=>load(state,{full});
        paging.error(retry);onError(error,retry);
      }
      return false;
    }
  }
  const quick=document.createElement('div');
  quick.className='card-actions date-shortcuts';
  quick.setAttribute('role','group');quick.setAttribute('aria-label','Quick dates in U.S. Central time');
  const dateButtons=orderDateRanges().map(({label,key})=>{
    const button=document.createElement('button');button.type='button';button.className='secondary';button.textContent=label;
    button.onclick=()=>{
      preset=key;
      const range=orderDateRanges().find(r=>r.key===key);
      controls.from.value=range.from;controls.to.value=range.to;
      form.dispatchEvent(new Event('change',{bubbles:true}));
    };
    button.dataset.range=key;quick.append(button);return button;
  });
  const clear=document.createElement('button');
  clear.type='button';clear.textContent='Clear search';clear.className='secondary';
  clear.onclick=()=>{lookup.value='';lookup.focus();lookup.dispatchEvent(new Event('input',{bubbles:true}));};
  form.append(quick);
  function sync(){
    const searching=!!lookup.value.trim();
    lookup.setCustomValidity(searching&&!orderNumber(lookup.value)?'Enter an order number, such as #1234.':'');
    for(const k of filters)controls[k].disabled=searching;
    quick.hidden=searching;
    dateButtons.forEach(button=>button.setAttribute('aria-pressed',String(preset===button.dataset.range)));
    clear.hidden=!searching;
    hint.textContent=searching?'Searching all orders. Clear search to restore your filters.':'Filters update automatically. Search by number across all dates and statuses.';
  }
  lookup.addEventListener('input',sync);
  lookup.addEventListener('keydown',event=>{if(event.key==='Escape'&&lookup.value){event.preventDefault();clear.click();}});
  form.addEventListener('change',event=>{
    if(event.target.type==='date')preset='';
    sync();
  });
  const {actions,note:hint}=autoFilters(form,{
    pending:message=>{version++;locate='';paging.pending(message);},
    apply:()=>{
      const next={number:String(orderNumber(lookup.value)||''),range:preset,page:1};
      for(const k of filters)next[k]=controls[k].value;
      load(next,{navigate:true});
    },
    reset:()=>{preset='';for(const k of ['number',...filters])controls[k].value=initial[k];sync();}
  });
  hint.id='lookup-hint';
  actions.prepend(clear);
  sync();
  return {refresh:(full=false)=>form.checkValidity()?load(state,{full}):Promise.resolve(false)};
}
