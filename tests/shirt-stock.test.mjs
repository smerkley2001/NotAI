import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStock,requireStock} from '../lib/shirt-stock.js';

const row={id:'medium',size_key:'M',color_key:'black',provider_variant_id:'4017',fulfillment_provider:'Printful'};
const area={product_id:71,printfiles:[{printfile_id:1,width:3600,height:4800,dpi:300}],variant_printfiles:[{variant_id:4017,placements:{front:1,back:1}}]};
const blank={id:4017,color:'Black',size:'M',availability_status:[{region:'US',status:'in_stock'}]};
function provider({variant=blank,regions=[{name:'north_america',availability:'in stock'}],technique='dtg',areas=area}={}){
  return {call:async(method,path)=>{
    assert.equal(method,'GET');
    if(path==='/products/71')return {product:{id:71},variants:[variant]};
    if(path.includes('printfiles'))return areas;
    assert.ok(path.startsWith('/v2/catalog-variants/4017/availability?'));
    return {catalog_variant_id:4017,techniques:[{technique,selling_regions:regions}]};
  }};
}
test('requires matching size, color, US stock, regional DTG stock and both print areas',async()=>{
  for(const [inputs,state] of [
    [{},'available'],
    [{variant:{...blank,color:'Navy'}},'unsupported'],
    [{areas:{...area,variant_printfiles:[]}},'unsupported'],
    [{variant:{...blank,availability_status:[{region:'US',status:'temporary_out_of_stock'}]}},'unavailable'],
    [{variant:{...blank,availability_status:[{region:'EU',status:'in_stock'}]}},'unknown'],
    [{technique:'embroidery'},'unknown'],
    [{regions:[{name:'north_america',availability:'out of stock'}]},'unavailable'],
    [{regions:[{name:'canada',availability:'in stock'}]},'unknown']
  ])assert.deepEqual(await checkStock([row],provider(inputs)),{medium:state});
});
test('customer can retry supplier errors and gets a size-specific message on a stockout',async()=>{
  await requireStock(row,{read:async()=>({medium:'available'})});
  await assert.rejects(requireStock(row,{read:async()=>{throw Error('supplier detail');}}),e=>e.status===503&&/design is saved/.test(e.message)&&!e.message.includes('supplier detail'));
  await assert.rejects(requireStock(row,{gift:true,read:async()=>({medium:'unavailable'})}),e=>e.status===422&&/black shirt in size M/.test(e.message)&&/gift selection is saved/.test(e.message));
});
