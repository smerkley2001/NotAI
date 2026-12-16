export {pageSize} from './owner-list-state.js';
export const paymentChoices={
  sales:'Paid and partially refunded',all:'All payment statuses',paid:'Paid',pending:'Pending payment',failed:'Payment failed',
  partially_refunded:'Partially refunded',refunded:'Refunded'
};
export const productionChoices={
  all:'All production statuses',open:'Open fulfillment',unfulfilled:'Awaiting production',
  in_production:'In production',produced:'Produced (shipped or delivered)',
  partially_shipped:'Partially shipped',shipped:'Shipped',delivered:'Delivered',cancelled:'Cancelled'
};
export const openStages=['unfulfilled','in_production','partially_shipped'];
export function defaults(desk){
  return {number:'',from:'',to:'',occasion:'',payment:desk?'paid':'all',production:desk?'open':'all',page:1};
}
export function placedDate(value){
  return value?new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric'}).format(new Date(value)):'';
}

export function validOrderDate(value){
  if(typeof value!=='string'||value<'2000-01-01'||value>'2100-01-01')return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(+date)&&date.toISOString().slice(0,10)===value;
}
export function orderNumber(input){
  if(typeof input!=='string')return null;
  const digits=/^(?:order\s*)?#?\s*([1-9]\d{0,15})$/i.exec(input.trim())?.[1];
  return digits&&Number.isSafeInteger(Number(digits))?Number(digits):null;
}

// Work with calendar dates, independently of the viewer's locale and DST.
export function orderDateRanges(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(now);
  const value=type=>Number(parts.find(p=>p.type===type).value);
  const date=ago=>new Date(Date.UTC(value('year'),value('month')-1,value('day')-ago)).toISOString().slice(0,10);
  return [
    {key:'today',label:'Today',from:date(0),to:date(0)},
    {key:'yesterday',label:'Yesterday',from:date(1),to:date(1)},
    {key:'7d',label:'Last 7 days',from:date(6),to:date(0)},
    {key:'30d',label:'Last 30 days',from:date(29),to:date(0)}
  ];
}

export function orderAge(order,now=Date.now()){
  if(!['paid','partially_refunded'].includes(order.payment_status)||!openStages.includes(order.fulfillment_status))return null;
  const elapsed=now-Date.parse(order.paid_at);
  if(!Number.isFinite(elapsed)||elapsed<0)return null;
  const minutes=Math.floor(elapsed/60000),hours=Math.floor(minutes/60);
  const age=hours>=24?Math.floor(hours/24)+'d '+hours%24+'h':hours?hours+'h '+minutes%60+'m':minutes?minutes+'m':'<1m';
  const threshold=order.fulfillment_status==='unfulfilled'?24:168;
  return {age,attention:hours>=threshold,threshold};
}
