import {client} from './member.js';
import {defaults,paymentChoices,productionChoices,pageSize} from './order-filters.js';

export function orderList({desk=false,root,fetchPage,render,onError}){
  const initial=defaults(desk);
  const url=new URL(location.href);
  let state={...initial};
  for(const key of Object.keys(state))if(url.searchParams.has(key))state[key]=url.searchParams.get(key);
  if(!Object.hasOwn(paymentChoices,state.payment))state.payment=initial.payment;
  if(!Object.hasOwn(productionChoices,state.production))state.production=initial.production;
  if(!/^[1-9]\d{0,7}$/.test(state.page))state.page=1;
  for(const k of ['from','to']){
    const date=new Date(state[k]+'T00:00:00Z');
    if(!Number.isFinite(+date)||date.toISOString().slice(0,10)!==state[k]||state[k]<'2000-01-01'||state[k]>'2100-01-01')state[k]='';
  }
  if(state.from&&state.to&&state.from>state.to)state.to='';
  let version=0;
  const form=document.createElement('form');
  form.className='order-filters';
  form.setAttribute('aria-label','Filter orders');
  form.innerHTML='<label>From date <input type="date" name="from"></label><label>Through date <input type="date" name="to"></label><label>Payment <select name="payment" aria-label="Payment status"></select></label><label>Production <select name="production" aria-label="Production status"></select></label><label>Occasion <select name="occasion"><option value="">All occasions</option></select></label><div class="card-actions"><button class="primary" type="submit">Apply filters</button><button class="secondary" type="button" name="clear">Reset filters</button></div>';
  for(const [name,choices] of Object.entries({payment:paymentChoices,production:productionChoices})){
    for(const [value,label] of Object.entries(choices))form.elements[name].add(new Option(label,value));
  }
  async function fillOccasions(){
    const {data}=await client.auth.getSession();
    if(!data.session)return;
    const response=await fetch('/api/owner?list=occasions',{headers:{Authorization:'Bearer '+data.session.access_token}});
    if(!response.ok)return;
    const {occasions}=await response.json();
    for(const item of occasions||[])form.elements.occasion.add(new Option(item.name,item.id));
    form.elements.occasion.value=state.occasion;
  }
  const summary=document.createElement('p');
  summary.className='hint';summary.setAttribute('role','status');summary.tabIndex=-1;
  const pager=document.createElement('form');
  pager.className='order-pager';pager.setAttribute('aria-label','Order pages');
  pager.innerHTML='<button class="secondary" type="button" name="prev">Previous</button><label>Page <input type="number" min="1" step="1" name="jump" required></label><span></span><button class="secondary" type="submit">Go</button><button class="secondary" type="button" name="next">Next</button>';
  function query(values){
    const q=new URLSearchParams();
    for(const k of Object.keys(initial))if(String(values[k])!==String(initial[k]))q.set(k,values[k]);
    return q;
  }
  const anchor=desk&&/^#[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(location.hash)?location.hash.slice(1):'';
  let locate=anchor;
  async function load(next=state,{full=false,navigate=false}={}){
    const seq=++version;
    const q=query(next);
    if(locate&&!navigate)q.set('focus',locate);
    try{
      const data=await fetchPage(q,full);
      if(seq!==version)return false;
      render(data);
      if(!form.isConnected){root.before(form,summary);root.after(pager);fillOccasions().catch(()=>{});}
      const info=data.pagination||{total:data.orders.length,page:1,pages:1,page_size:pageSize};
      state={...next,page:info.page};
      for(const k of ['from','to','payment','production','occasion'])form.elements[k].value=state[k];
      const focusNote=data.focus_missing?'The linked order is outside this view. ':'';
      const first=(info.page-1)*info.page_size;
      summary.textContent=focusNote+(info.total?'Showing '+(first+1)+'–'+(first+data.orders.length)+' of '+info.total+' orders.':'No orders match these filters.')+' Dates are in U.S. Central time.';
      pager.hidden=info.pages<=1;
      const controls=pager.elements;
      controls.prev.disabled=info.page===1;controls.next.disabled=info.page===info.pages;
      controls.jump.max=info.pages;controls.jump.value=info.page;pager.querySelector('span').textContent='of '+info.pages;
      const current=new URL(location.href);
      for(const k of Object.keys(initial))current.searchParams.delete(k);
      for(const [k,v] of query(state))current.searchParams.set(k,v);
      if(navigate&&desk)current.hash='';
      history.replaceState(history.state,'',current);
      if(navigate){summary.focus({preventScroll:true});form.scrollIntoView({block:'start'});}
      else if(locate)document.getElementById(locate)?.scrollIntoView();
      locate='';
      return true;
    }catch(error){if(seq===version)onError(error);return false;}
  }
  form.oninput=()=>form.elements.to.setCustomValidity('');
  form.onsubmit=e=>{
    e.preventDefault();
    const filters=Object.fromEntries(new FormData(form));
    if(filters.from&&filters.to&&filters.to<filters.from){
      form.elements.to.setCustomValidity('Choose an end date on or after the start date.');form.elements.to.reportValidity();return;
    }
    load({...filters,page:1},{navigate:true});
  };
  form.elements.clear.onclick=()=>{form.elements.to.setCustomValidity('');load({...initial},{navigate:true});};
  pager.elements.prev.onclick=()=>load({...state,page:state.page-1},{navigate:true});
  pager.elements.next.onclick=()=>load({...state,page:state.page+1},{navigate:true});
  pager.onsubmit=e=>{e.preventDefault();load({...state,page:Number(pager.elements.jump.value)},{navigate:true});};
  return {refresh:(full=false)=>load(state,{full})};
}
