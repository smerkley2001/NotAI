import {money} from './design-model.js';
import {garmentFor} from './garments.js';
import {inspiration} from './inspiration-data.js';
import {templates} from './collections.js';
import {el} from './growth-ui.js';

const amount=n=>Number.isFinite(n)?money(n):'—';
const titles=new Map([...inspiration,...templates.flatMap(t=>t.starters)].map(x=>[x.id,x.name]));
function ideaTitle(key){
 if(titles.has(key))return titles.get(key);
 if(key.startsWith('c:')){
   const [,slug,version,index]=key.split(':');
   return slug+' · design '+index+' (v'+version+')';
 }
 return key.replace('starter-','').replaceAll('-',' ');
}
function grid(title,columns,rows,empty){
 const section=el('section',undefined,'card performance-section');
 const heading=el('h3',title);section.append(heading);
 if(!rows.length){section.append(el('p',empty,'meta'));return section;}
 const wrap=el('div',undefined,'performance-scroll'),table=el('table');
 wrap.tabIndex=0;wrap.setAttribute('role','region');wrap.setAttribute('aria-label',title);
 table.setAttribute('aria-label',title);
 const head=table.createTHead().insertRow(),body=table.createTBody();
 for(const text of columns){const th=el('th',text);th.scope='col';head.append(th);}
 for(const row of rows){
   const tr=body.insertRow();
   row.forEach((value,i)=>{const cell=el(i?'td':'th',String(value));if(!i)cell.scope='row';tr.append(cell);});
 }
 wrap.append(table);section.append(wrap);return section;
}
function stats(pairs){
 const root=el('div',undefined,'impact-grid');
 for(const [label,value] of pairs){
   const item=el('div',undefined,'impact-stat');item.append(el('span',label),el('strong',String(value)));root.append(item);
 }
 return root;
}
export function performancePanel(root,data,segmented){
 const {shop,stops}=data;
 const all=el('section',undefined,'card performance-section');
 all.append(el('h2','Shop performance'),el('p','All USD orders created in the selected dates, including refunded orders. Device and source filters apply only to measured sessions.','meta'));
 all.append(stats([['Paid orders',shop.orders],['Net revenue',amount(shop.revenue)],['Contribution',amount(shop.contribution)],['New customers',shop.new_customers],
   ['QR orders',shop.qr_orders],['QR net revenue',amount(shop.qr_revenue)],['Referral credit issued, net',amount(shop.issued)],['Credit used at checkout',amount(shop.redeemed)]]));
 all.append(el('p','QR orders have a recorded shirt referral, including pending or reversed rewards. Issued credit is net of reversals. Pending rewards total '+amount(shop.pending)+'.','meta'));
 const insight=el('div',undefined,'acquisition-limit');
 insight.append(el('h3','First-order break-even ad spend'));
 if(shop.first_order_limit==null){
   insight.append(el('p',shop.new_customers?'Complete first-order cost, fee and refund reviews to see the average per new customer.':'No first purchases in this period.'));
 }else{
   insight.append(el('strong',amount(Math.max(0,shop.first_order_limit))+' per new customer'));
   if(shop.first_order_limit<0)insight.append(el('p','Average contribution after referral reserves is already negative ('+amount(shop.first_order_limit)+').'));
   insight.append(el('p','Based on '+shop.new_customers+' first purchases. This is a break-even estimate before overhead. Allow room for profit, further refunds and future costs.','meta'));
 }
 insight.append(el('p','First purchase per account, by order creation date. Uses net revenue after credits, refunds and tax, less actual fulfillment costs, payment fees, and issued or pending referral rewards. No repeat purchases assumed.','meta'));
 all.append(insight);
 if(shop.incomplete){
   const note=el('p',shop.incomplete+' orders need cost, fee or refund review. Contribution is hidden for affected totals. ');
   const link=el('a','Review finances →');link.href='/finances.html';note.append(link);all.append(note);
 }
 if(shop.estimated_refunds)all.append(el('p','Net revenue includes estimated refund tax for '+shop.estimated_refunds+' orders.','meta'));
 all.append(el('p','Recorded marketing spend '+amount(data.marketing)+' · Untagged '+amount(data.untagged)+' · A dash indicates insufficient records.','meta'));
 const styles=grid('Contribution by shirt style',['Style','Shirts','Orders','Net revenue','Contribution','To review'],
   data.styles.map(s=>[garmentFor(s.style)?.label||(s.style==='mixed'?'Mixed styles':'Other'),s.shirts,s.orders,amount(s.revenue),amount(s.contribution),s.incomplete]),'No paid orders in this period.');
 styles.append(el('p','Contribution deducts confirmed product, fulfillment and payment costs. Marketing, overhead and newly issued referral credits are shown separately.','meta'));
 const campaigns=grid('Which campaigns led to purchases?',['Campaign','Sessions','Orders','New buyers','Net revenue','Contribution',...(segmented?[]:['Ad spend','Spend / new buyer'])],
   data.campaigns.map(c=>[c.campaign,c.visits,c.orders,c.new_customers,amount(c.revenue),amount(c.contribution),...(segmented?[]:[amount(c.spend),c.new_customers&&c.spend>=0&&c.spend!=null?amount(Math.round(c.spend/c.new_customers)):'—'])]),
   'No tagged activity yet. Copy an ad link in Occasions and record campaign expenses in Finance.');
 campaigns.append(el('p',segmented?'Clear the device and source filters to compare spending.':'Spending includes actual marketing expenses dated in this period, net of corrections. Spend per new buyer uses only linked first purchases. Unmeasured sales may make that figure look high.','meta'));
 const first=grid('Where did these visits start?',['Original source','Original campaign','Visits','Orders','Net revenue'],
   (data.first_campaigns||[]).map(c=>[c.source,c.campaign||'Untagged',c.visits,c.orders,amount(c.revenue)]),'No measured visits in this period.');
 first.append(el('p','This groups the same orders by the first opted-in visit within 24 hours. A later ad can start a new measured session. Count each purchase only once across these two views.','meta'));
 const ideas=grid('Which starting points get used?',['First idea chosen','Sessions','Orders','Net revenue'],
   data.ideas.map(i=>[ideaTitle(i.idea_key),i.visits,i.orders,amount(i.revenue)]),'No measured starter choices yet.');
 ideas.append(el('p','Orders are linked to sessions that tried each idea. Shoppers can edit or replace an idea before they buy.','meta'));
 const stopNames=[['visit','Visited only'],['started','Started a design'],['personalized','Personalized'],['review','Previewed'],['checkout','Reviewed an order'],['payment','Opened secure payment']];
 const stopsPanel=grid('Where did shoppers pause?',['Furthest step without payment','Sessions'],
   stopNames.filter(([key])=>stops[key]).map(([key,label])=>[label,stops[key]]),'No unfinished measured sessions.');
 stopsPanel.append(el('p','A session counts once at its furthest recorded step. Shoppers can return and finish later.','meta'));
 root.replaceChildren(all,styles,el('h2','Measured campaigns and designs'),el('p','Opt-in sessions first seen during this period, including later linked purchases. Purchases use the latest eligible ad or the original visit if there was no later ad. Device and source filters apply to the purchasing session.','meta'),campaigns,first,ideas,stopsPanel);
}
