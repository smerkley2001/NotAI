import {collectionPath} from '../src/collections.js';
import {occasionOrderingOpen} from '../src/occasion-ordering.js';
import {canonicalOrigin} from '../src/qr.js';
import {money} from '../src/design-model.js';

const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function collectionHtml(collection,offer=null){
 const {name,slug,description,starters}=collection;
 const active=!collection.id||occasionOrderingOpen(collection);
 const quoted=active&&Number.isSafeInteger(offer?.price)&&offer.price>0&&Number.isSafeInteger(offer.shipping)&&offer.shipping>=0;
 const price=quoted?'From '+money(offer.price):'';
 const rate=quoted?(offer.shipping===0?'U.S. shipping included':money(offer.shipping)+' U.S. shipping per order'):'';
 const title=escape('Custom '+name+' T-shirts · Not AI, Just I.');
 const headline=escape(collection.headline||(slug==='christmas'?'Make their Christmas shirt personal.':name+' shirts made personal.'));
 const intro=escape(description||'Start with a design and make it your own.');
 const url=canonicalOrigin+collectionPath(slug);
 const payload=JSON.stringify(collection).replaceAll('<','\\u003c');
 const link=i=>'/?'+new URLSearchParams({[collection.id?'occasion':'collection']:slug,idea:i,...(collection.id?{edition:collection.version}:{})});
 function card(idea,i){
   const action=i?'Customize this idea':'Make this shirt yours';
   return `<article class="campaign-design"><div class="campaign-image" data-idea="${i}"></div>
     <div><h2>${escape(idea.name)}</h2><p>${escape(idea.line1)}<br>${escape(idea.line2)}</p>
     ${active?'<a class="'+(i?'secondary':'primary')+'" data-customize href="'+escape(link(i))+'">'+action+'</a>':''}</div></article>`;
 }
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta name="referrer" content="no-referrer"><title>${title}</title>
 <link rel="canonical" href="${url}"><meta name="description" content="${intro}">
 <meta property="og:title" content="${headline}"><meta property="og:type" content="website">
 <meta property="og:description" content="${intro}"><meta property="og:url" content="${url}">
 <meta property="og:image" content="${canonicalOrigin}/shirt-black-front.png">
 ${['account','mockup','navigation','theme'].map(n=>'<link rel="stylesheet" href="/assets/'+n+'.css">').join('')}
 <script type="module" src="/assets/navigation.js"></script><script type="module" src="/assets/collection-page.js"></script>
 </head><body data-page="collection" data-collection="${escape(slug)}">
 <header><a class="brand" href="/">Not AI, Just I.</a><nav class="nav" aria-label="Main"><a href="/">Create</a><a href="/occasions.html">Occasions</a></nav></header>
 <main class="campaign"><div class="campaign-hero${active?'':' ordering-closed'}"><div><p class="eyebrow">${escape(name)} · Custom tees</p><h1>${headline}</h1>
 <p class="lead">${intro}</p><p${active?'':' role="status"'}>${active?'Edit both lines, pick a symbol and try different colors.':'Ordering is closed for this collection. You can still create an everyday shirt.'}</p>
 ${active?`<div class="campaign-offer">
 ${quoted?`<div><strong>${price}</strong><span>${rate}</span></div>`:''}
 <span>Each shirt has a unique QR code. Earn $3 in store credit when a qualifying order inspired by your shirt ships.</span></div>`:''}
 <a data-customize href="/">Start with my own words</a></div>${card(starters[0],0)}</div>
 ${active?'<p class="campaign-delivery">Printing and U.S. delivery typically take 5–9 business days after design approval. Holiday arrival dates are not guaranteed. <a href="/help.html#delivery" target="_blank" rel="noopener">Delivery &amp; returns</a></p>':''}
 ${starters.length>1?'<h2>More starting points</h2><div class="campaign-grid">'+starters.slice(1).map((idea,i)=>card(idea,i+1)).join('')+'</div>':''}
 <p class="meta">Previews are illustrative. Your unique QR code is printed on the back.</p>
 <a href="/occasions.html">Explore more occasions →</a></main><script id="campaign" type="application/json">${payload}</script></body></html>`;
}
