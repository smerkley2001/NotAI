import {checkStock,stockFields} from '../lib/shirt-stock.js';
import {ownerOrderPage} from '../lib/owner-order-page.js';
import {db,noStore,respondError,validUuid} from '../lib/server.js';import {owner,settings,readiness,ready,validateSettings,validateVariant,merchantWrites} from '../lib/shop.js';
export default async function handler(req,res){noStore(res);if(!['GET','POST'].includes(req.method))return res.status(405).end();try{await owner(req);const r=readiness();if(req.method==='GET'){if(!r.database)return res.status(200).json({readiness:r,settings:null,variants:[],orders:[]});const store=db();
 if(req.query?.list==='occasions'){
   const choices=await store.from('occasions').select('id,name').order('name');
   if(choices.error)throw choices.error;
   return res.status(200).json({occasions:choices.data});
 }
 // Focused owner pages do not need customer orders or unrelated catalog data.
 if(['dashboard','payments','shipping'].includes(req.query?.view))return res.status(200).json({readiness:r,settings:await settings(store)});
 if(req.query?.view==='products'){
   const variants=await store.from('product_variants').select('*').order('created_at').order('id');
   if(variants.error)throw variants.error;
   return res.status(200).json({readiness:r,variants:variants.data});
 }
 const orders=ownerOrderPage(store,req.query||{},'id,order_number,payment_status,fulfillment_status,created_at,total_minor,currency,order_items(product_snapshot,occasion_name:personalization_snapshot->occasion->>name)');
 if(req.query?.list==='orders')return res.status(200).json(await orders);
 const [s,v,page]=await Promise.all([settings(store),store.from('product_variants').select('*').order('created_at').order('id'),orders]);
 if(v.error)throw v.error;
 return res.status(200).json({readiness:r,settings:s,variants:v.data,...page});}
 merchantWrites();const b=typeof req.body==='string'?JSON.parse(req.body):req.body;const store=db();if(b?.action==='settings'){const value=validateSettings(b);if(value.ordering_open){if(!ready(r))throw Object.assign(new Error('Complete the payment setup checklist before opening orders.'),{status:400});const count=await store.from('product_variants').select('id',{count:'exact',head:true}).eq('active',true);if(count.error)throw count.error;if(!count.count)throw Object.assign(new Error('Add at least one active product first.'),{status:400});}const result=await store.from('shop_settings').update(value).eq('id',true);if(result.error)throw result.error;return res.status(200).json({saved:true});}
 if(b?.action==='variant'){const value=validateVariant(b);
 if(value.fulfillment_provider==='Printful'&&value.provider_variant_id){
   const known=await store.from('product_variants').select('supplier_cost_minor')
     .eq('fulfillment_provider','Printful').eq('provider_product_id',value.provider_product_id)
     .eq('provider_variant_id',value.provider_variant_id).eq('color_key',value.color_key).eq('size_key',value.size_key)
     .not('supplier_cost_minor','is',null).order('supplier_checked_at',{ascending:false,nullsFirst:false}).limit(1).maybeSingle();
   if(known.error)throw known.error;
   const cost=known.data?.supplier_cost_minor;
   if(cost!=null&&value.price_minor<cost&&b.acknowledged_cost_minor!==cost)
     throw Object.assign(new Error('This price is below the latest recorded print cost. Refresh the catalog, then review and confirm the price.'),{status:409});
 }
 if(value.active&&value.fulfillment_provider==='Printful'){
   let original=null;
   if(b.id&&validUuid(b.id)){const r=await store.from('product_variants').select(stockFields+',active').eq('id',b.id).maybeSingle();if(r.error)throw r.error;original=r.data;}
   const identity=['provider_product_id','provider_variant_id','fulfillment_provider','color_key','size_key'];
   if(!original?.active||identity.some(k=>original[k]!==value[k])){
     const stock=await checkStock([{...value,id:'candidate'}]);
     if(stock.candidate!=='available')throw Object.assign(new Error('Printful could not verify this exact shirt style, color, size and front/back print as available. Save it as inactive until availability can be confirmed.'),{status:422});
   }
 }
 let query;if(b.id){if(!validUuid(b.id))throw Object.assign(new Error('Invalid product.'),{status:400});query=store.from('product_variants').update(value).eq('id',b.id);}else query=store.from('product_variants').insert(value);const result=await query.select('id').single();if(result.error)throw Object.assign(new Error('Could not save product. Use a unique SKU.'),{status:400});return res.status(200).json({id:result.data.id});}
 if(b?.action==='production'){if(!validUuid(b.order_id))throw Object.assign(new Error('Invalid order.'),{status:400});const result=await store.from('orders').update({fulfillment_status:'in_production',updated_at:new Date().toISOString()}).eq('id',b.order_id).eq('payment_status','paid').eq('fulfillment_status','unfulfilled').select('id').single();if(result.error)throw Object.assign(new Error('Only a paid, unfulfilled order can enter production.'),{status:409});return res.status(200).json({saved:true});}throw Object.assign(new Error('Unknown action.'),{status:400});}catch(e){respondError(res,e);}}
