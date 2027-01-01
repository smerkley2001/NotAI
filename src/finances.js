import {protectView} from './private-view.js';
import {ownerPager,autoFilters} from './owner-list.js';
import {pageSize,pageInfo,pageNumber,saveListQuery} from './owner-list-state.js';
import {mountOwnerMenu} from './owner-menu.js';
import {printfulCostRows} from './printful-costs.js';
import {client,login,fail,notify,requireWrites} from './member.js';import {money} from './design-model.js';
protectView(client);
const $=id=>document.getElementById(id),detail=location.pathname.endsWith('finance-entry.html'),orderId=new URLSearchParams(location.search).get('order');let orderOffset=0,entryOffset=0,busy=false,requestSignature=null,requestKey=null,loadVersion=0;
const labels={cogs_product:'Printful / garment and printing',cogs_shipping:'Supplier shipping',cogs_supplier_tax:'Supplier tax',cogs_packaging:'Packaging',cogs_other:'Other fulfillment cost',payment_fee:'Payment processor fee',opex_software:'Software and hosting',opex_marketing:'Marketing',opex_other:'Other operating expense'};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
let from='2000-01-01',to=today();
if(!detail){const d=new Date(to+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-29);from=d.toISOString().slice(0,10);}
const defaultPeriod={from,to},url=new URL(location.href);
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&value>='2000-01-01'&&value<='2100-01-01'&&Number.isFinite(+new Date(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
if(!detail){
  const a=url.searchParams.get('from')||from,b=url.searchParams.get('to')||to;
  if(validDate(a)&&validDate(b)&&a<=b){from=a;to=b;}
  $('from').value=from;$('to').value=to;
  orderOffset=Math.min(4000,pageNumber(url.searchParams.get('page'))-1)*pageSize;
}
entryOffset=Math.min(4000,pageNumber(url.searchParams.get('entry_page'))-1)*pageSize;
const entryPager=ownerPager({root:$('finance-entries'),noun:'entries',label:'Entry pages',onPage:page=>{entryOffset=(page-1)*pageSize;load({focusEntries:true});}});
const orderPager=detail?null:ownerPager({root:$('financial-orders'),noun:'orders',label:'Order pages',onPage:page=>{orderOffset=(page-1)*pageSize;load({focusOrders:true});}});

function el(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e;}
const cash=v=>v===null||v===undefined?'Not reviewed':money(Number(v),'USD');
async function ownerRequest(url, body) {
  const {data} = await client.auth.getSession();
  if (!data.session) {
    login(detail ? '/finance-entry.html' + (orderId ? '?order=' + encodeURIComponent(orderId) : '') : '/finances.html');
    throw new Error('Sign in with your owner account.');
  }
  const response = await fetch(url, {method: body ? 'POST' : 'GET',
    headers: {Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json'},
    ...(body ? {body: JSON.stringify(body)} : {})});
  const out = await response.json();
  if (!response.ok) throw new Error(out.error);
  return out;
}
function call(offset=0,body) {
  const query = new URLSearchParams({from,to,offset:String(offset),page_size:String(pageSize)});
  if (orderId) query.set('order',orderId);
  return ownerRequest('/api/finance' + (body ? '' : '?' + query),body);
}
function supplierBreakdown(id) {
  const details = el('details'), body = el('div');
  details.append(el('summary','See Printful cost breakdown'),body);
  let loading = false, loaded = false;
  details.ontoggle = async () => {
    if (!details.open || loading || loaded) return;
    loading = true;
    body.replaceChildren(el('p','Loading supplier costs…'));
    try {
      const cost = await ownerRequest('/api/fulfillment?costs=' + encodeURIComponent(id));
      const rows = printfulCostRows(cost), list = el('dl');
      for (const [label, value] of [...rows, ['Current Printful total', cost.total]]) {
        list.append(el('dt',label),el('dd',cash(value)));
      }
      body.replaceChildren(list);
      if (!rows.length) body.append(el('p','Printful has supplied only the order total.'));
      loaded = true;
    } catch {
      body.replaceChildren(el('p','The current breakdown is unavailable. Reopen it to try again.'));
    } finally { loading = false; }
  };
  return details;
}
function metrics(root,pairs){root.replaceChildren();for(const [label,value] of pairs){const c=el('article','','card');c.append(el('p',label),el('strong',value));root.append(c);}}
function orderMetrics(order, sources = {}) {
  const supplier = sources?.printful;
  const recorded = (key, reviewed, empty) =>
    sources?.[key] || reviewed || Number(order[key]) !== 0 ? cash(order[key]) : empty;
  const rows = [['Net revenue', cash(order.net_revenue)]];
  if(order.dispute_count)rows.push(['Stripe dispute balance impact (including dispute fees)',order.dispute_net==null?'Awaiting USD settlement':cash(order.dispute_net)]);
  if (supplier) {
    rows.push(['Printful fulfillment estimate', supplier.quote_minor == null ? 'Awaiting quote' : cash(supplier.quote_minor)]);
  }
  rows.push(['Actual fulfillment costs', recorded('cogs_actual', order.cogs_complete, 'Not recorded')]);
  if (!supplier || sources.cogs_estimate || Number(order.cogs_estimate) !== 0) {
    rows.push(['Manual fulfillment estimate', recorded('cogs_estimate', false, 'No estimate recorded')]);
  }
  rows.push(
    ['Actual payment fees', recorded('fees_actual', order.fees_complete, 'Not recorded')],
    ['Estimated payment fees', recorded('fees_estimate', false, 'No estimate recorded')],
    ['Gross profit' + (order.refund_estimated ? ' (provisional)' : ''), cash(order.gross_profit)],
    ['Gross margin', order.gross_margin_percent == null ? 'Not available' : order.gross_margin_percent + '%'],
    ['Contribution after fees', cash(order.contribution)]
  );
  metrics($('order-summary'), rows);
  const note = $('supplier-note');
  note.replaceChildren();
  note.hidden = !supplier;
  if (supplier) {
    const link = el('a', 'View fulfillment details');
    link.href = '/fulfillment.html#' + order.id;
    const message = supplier.status === 'failed' ? 'Printful reported a failed submission. ' : '';
    const text = el('p',message + 'Record the supplier invoice below when available. ');
    text.append(link);
    note.append(text);
    if (supplier.id) note.append(supplierBreakdown(order.id));
  }
}
function entries(data){const root=$('finance-entries');root.replaceChildren();if(!data.entries.length)root.append(el('p','No entries on this page. Record costs and expenses to begin.'));for(const e of data.entries){const c=el('article','','card');c.append(el('h3',labels[e.category]),el('p',cash(e.amount_minor)+' · '+e.basis+' · '+e.occurred_on),el('p',e.note),el('p',[e.provider,e.reference].filter(Boolean).join(' · ')));if(e.order_id){const a=el('a','Open order finances','secondary');a.href='/finance-entry.html?order='+e.order_id;c.append(a);}if(!e.reversed&&!e.reverses_id){const b=el('button','Reverse mistaken entry','secondary');b.onclick=async()=>{const reason=prompt('Reason for correcting this entry (the original will be preserved):');if(!reason?.trim())return;await mutation(b,{action:'entry',request_key:crypto.randomUUID(),reverses_id:e.id,note:reason.trim()});};c.append(b);}else c.append(el('p',e.reverses_id?'Correction reversal':'Reversed — original kept for history'));root.append(c);}}
function pendingReport(message='Updating report…'){
 if(!detail){$('finance-summary').setAttribute('aria-busy','true');$('coverage').textContent=message;}
}
let reviewEdits=0,savedReviewEdits=0,reviewVersion=null;
$('review-form')?.addEventListener('input',()=>{reviewEdits++;});
function updateReviewForm(order){
  if(reviewEdits!==savedReviewEdits)return;
  // Paging the ledger must not silently rebase edits onto a newer refund.
  reviewVersion=order.review_version;
  $('cogs-complete').checked=order.cogs_complete;
  $('fees-complete').checked=order.fees_complete;
  const taxIsCurrent=order.recorded_refund_total_minor===order.refunded_minor&&order.recorded_refund_tax_minor!=null;
  $('refund-tax').value=taxIsCurrent?(order.recorded_refund_tax_minor/100).toFixed(2):'';
}
async function load({focusOrders=false,focusEntries=false}={}){
 const version=++loadVersion;entryPager.pending();orderPager?.pending();pendingReport();
 try{
 const [data,extra]=await Promise.all([call(orderOffset),entryOffset===orderOffset?null:call(entryOffset)]);
 if(version!==loadVersion)return;
 const entryData=extra||data;
 const entryInfo=pageInfo(entryData.entry_count,entryOffset/pageSize+1),orderInfo=pageInfo(data.summary.order_count,orderOffset/pageSize+1);
 if(entryInfo.page!==entryOffset/pageSize+1||(!detail&&orderInfo.page!==orderOffset/pageSize+1)){
   entryOffset=(entryInfo.page-1)*pageSize;orderOffset=(orderInfo.page-1)*pageSize;return load({focusOrders,focusEntries});
 }
 $('finance-content').hidden=false;mountOwnerMenu();entries(entryData);
 entryPager.update(entryInfo,{focus:focusEntries});
 saveListQuery({entry_page:entryInfo.page,...(!detail?{from,to,page:orderInfo.page}:{})},{entry_page:1,page:1,...defaultPeriod});
 if(detail){if(orderId){const o=data.orders[0];if(!o)throw new Error('Paid USD order not found.');$('finance-title').textContent='Costs for order #'+o.order_number;$('order-financials').hidden=false;orderMetrics(o,data.cost_sources);updateReviewForm(o);$('review-history').replaceChildren(...data.reviews.map(r=>el('p','Review '+new Date(r.created_at).toLocaleString()+': fulfillment '+(r.details.cogs_complete?'complete':'incomplete')+', fees '+(r.details.fees_complete?'complete':'incomplete'))));}return;}
 $('finance-summary').setAttribute('aria-busy','false');
 const s=data.summary;metrics($('finance-summary'),[['Net sales excluding tax',cash(s.net_revenue)],...(data.dispute_count?[['Separate Stripe dispute balance impact',data.dispute_net==null?'Awaiting USD settlement':cash(data.dispute_net)]]:[]),['Revenue refunded',cash(s.refunds_excluding_tax)],['Recorded fulfillment costs',cash(s.recorded_cogs)],['Gross profit'+(s.estimated_refunds?' (provisional)':''),cash(s.gross_profit)],['Gross margin',s.gross_margin_percent===null?'Not available':s.gross_margin_percent+'%'],['Payment fees recorded',cash(s.recorded_fees)],['Contribution after fees',cash(s.contribution)],['Operating expenses',cash(s.operating_expenses)],['After operating expenses',cash(s.after_expenses)],['Outstanding store credit (all time)',cash(data.credit_liability)],['Customer tax, net of refunds',cash(s.net_customer_tax)]]);$('coverage').textContent=s.order_count+' paid orders. '+s.missing_cogs+' with fulfillment costs not reviewed; '+s.missing_fees+' with fees not reviewed; '+s.estimated_refunds+' with provisional refund allocation. Profit totals require complete cost coverage.';
 const root=$('financial-orders');root.replaceChildren();if(!data.orders.length)root.append(el('p','No paid orders on this page.'));for(const o of data.orders){const c=el('article','','card');c.append(el('h3','Order #'+o.order_number),el('p','Net revenue '+cash(o.net_revenue)+' · gross profit '+cash(o.gross_profit)),el('p','Gross margin '+(o.gross_margin_percent===null?'not available':o.gross_margin_percent+'%')+' · '+o.payment_status.replaceAll('_',' ')+(o.dispute_count?' · Stripe dispute balance impact '+(o.dispute_net==null?'pending':cash(o.dispute_net)):'')),el('p',(o.cogs_complete?'Fulfillment reviewed':'Fulfillment costs incomplete')+' · '+(o.fees_complete?'Fees reviewed':'Fees incomplete')+(o.refund_estimated?' · provisional refund split':'')));const a=el('a','Review order costs','secondary');a.href='/finance-entry.html?order='+o.id;c.append(a);root.append(c);}orderPager.update(orderInfo,{focus:focusOrders});
 }catch(error){if(version===loadVersion){entryPager.error(()=>load());orderPager?.error(()=>load());pendingReport('The report could not be updated. Retry the results below.');fail(error);}}
}
async function mutation(button,body){if(busy)return;const submittedReviewEdits=reviewEdits;busy=true;button.disabled=true;try{requireWrites();await call(0,body);if(body.action==='review')savedReviewEdits=submittedReviewEdits;notify('Financial record saved.');requestSignature=null;requestKey=null;await load();return true;}catch(e){fail(e);return false;}finally{busy=false;button.disabled=false;}}
if(detail){for(const [value,label] of Object.entries(labels).filter(([k])=>orderId?!k.startsWith('opex_'):k.startsWith('opex_'))){const o=el('option',label);o.value=value;$('category').append(o);}$('occurred').value=today();
const campaign=$('campaign-code'),reference=$('reference');
function tag(){
 const enabled=$('category').value==='opex_marketing'&&!orderId;
 $('campaign-entry').hidden=!enabled;campaign.disabled=!enabled;
 const code=enabled?campaign.value.trim().toLowerCase():'';
 campaign.setCustomValidity(code&&!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.ad\d{1,3})?$/.test(code)?'Use a page slug like soccer or soccer.ad1.':'');
 const ref=(code?'[campaign:'+code+'] ':'')+reference.value;
 reference.setCustomValidity(ref.length>200?'Shorten the reference to leave room for the campaign code.':'');
 return ref;
}
$('category').addEventListener('change',tag);campaign.oninput=reference.oninput=tag;tag();
$('entry-form').onsubmit=async e=>{e.preventDefault();
const taggedReference=tag();if(!$('entry-form').reportValidity())return;
const amount=Math.round(Number($('amount').value)*100)*($('cost-credit').checked?-1:1);const body={action:'entry',order_id:orderId||null,category:$('category').value,basis:$('basis').value,amount_minor:amount,occurred_on:$('occurred').value,provider:$('provider').value,reference:taggedReference,note:$('note').value};const signature=JSON.stringify(body);if(requestSignature!==signature){requestSignature=signature;requestKey=crypto.randomUUID();}if(await mutation(e.submitter,{...body,request_key:requestKey})){$('amount').value='';$('note').value='';$('reference').value='';campaign.value='';tag();$('cost-credit').checked=false;}};$('review-form').onsubmit=e=>{e.preventDefault();mutation(e.submitter,{action:'review',order_id:orderId,review_version:reviewVersion,cogs_complete:$('cogs-complete').checked,fees_complete:$('fees-complete').checked,refund_tax_minor:$('refund-tax').value===''?null:Math.round(Number($('refund-tax').value)*100)});};}
else{
 autoFilters($('period-form'),{
   pending:message=>{loadVersion++;entryPager.pending(message);orderPager.pending(message);pendingReport(message);},
   reset:()=>{$('from').value=defaultPeriod.from;$('to').value=defaultPeriod.to;},
   apply:()=>{from=$('from').value;to=$('to').value;orderOffset=entryOffset=0;load();}
 });
}
load();
