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
  return {from:'',to:'',occasion:'',payment:desk?'paid':'all',production:desk?'open':'all',page:1};
}
export function placedDate(value){
  return value?new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric'}).format(new Date(value)):'';
}
