import {ownerPager,autoFilters} from './owner-list.js';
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
  form.className='owner-filters';
  form.setAttribute('aria-label','Filter orders');
  form.innerHTML='<label>From date <input type="date" min="2000-01-01" max="2100-01-01" name="from"></label><label>Through date <input type="date" min="2000-01-01" max="2100-01-01" name="to"></label><label>Payment <select name="payment" aria-label="Payment status"></select></label><label>Production <select name="production" aria-label="Production status"></select></label><label>Occasion <select name="occasion"><option value="">All occasions</option></select></label>';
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
  const paging=ownerPager({root,noun:'orders',label:'Order pages',
    onPage:page=>load({...state,page},{navigate:true,focus:true})});
  for(const k of ['from','to','payment','production'])form.elements[k].value=state[k];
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
  async function load(next=state,{full=false,navigate=false,focus=false}={}){
    const seq=++version;
    state={...next};
    paging.pending();
    const q=query(next);
    if(locate&&!navigate)q.set('focus',locate);
    try{
      const data=await fetchPage(q,full);
      if(seq!==version)return false;
      render(data);
      const info=data.pagination||{total:data.orders.length,page:1,pages:1,page_size:pageSize};
      state={...next,page:info.page};
      const focusNote=data.focus_missing?'The linked order is outside this view. ':'';
      paging.update(info,{prefix:focusNote,suffix:'Dates are in U.S. Central time.',focus});
      const current=new URL(location.href);
      for(const k of Object.keys(initial))current.searchParams.delete(k);
      for(const [k,v] of query(state))current.searchParams.set(k,v);
      if(navigate&&desk)current.hash='';
      history.replaceState(history.state,'',current);
      if(!navigate&&locate)document.getElementById(locate)?.scrollIntoView();
      locate='';
      return true;
    }catch(error){if(seq===version){paging.error(()=>load(state));onError(error);}return false;}
  }
  autoFilters(form,{
    pending:message=>{version++;locate='';paging.pending(message);},
    apply:()=>load({...Object.fromEntries(new FormData(form)),page:1},{navigate:true}),
    reset:()=>{for(const k of ['from','to','payment','production','occasion'])form.elements[k].value=initial[k];}
  });
  return {refresh:(full=false)=>form.checkValidity()?load(state,{full}):Promise.resolve(false)};
}
