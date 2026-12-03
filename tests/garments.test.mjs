import {safeNext} from '../src/profile.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {checkStock} from '../lib/shirt-stock.js';
import {garmentLayouts} from '../lib/printful-layout.js';
import {validateDesign,shirtSizes} from '../src/design-model.js';
import {artwork} from '../src/proof.js';
import {backArtwork} from '../src/back-artwork.js';
import {garments,shirtColors,printInk} from '../src/garments.js';

test('multiple garments verify their own variant, color, size and print areas',async()=>{
  const rows=garments.map((g,i)=>({id:String(g.id),provider_product_id:g.id,provider_variant_id:String(100+i),fulfillment_provider:'Printful',color_key:'sport-grey',size_key:'5XL'}));
  let active=0,max=0;const paths=[];
  const provider={async call(method,path){
    assert.equal(method,'GET');paths.push(path);
    const product=Number(path.match(/(?:products|printfiles)\/(\d+)/)?.[1]);
    const row=rows.find(r=>r.provider_product_id===product);
    if(path.startsWith('/products/'))return {product:{id:product},variants:[{id:Number(row.provider_variant_id),color:'Sport Grey',size:'5XL',availability_status:[{region:'US',status:'in_stock'}]}]};
    if(path.includes('printfiles'))return {product_id:product,variant_printfiles:[{variant_id:Number(row.provider_variant_id),placements:{front:1,back:1}}],printfiles:[{printfile_id:1,width:3600,height:4800,dpi:300}]};
    active++;max=Math.max(max,active);await new Promise(r=>setTimeout(r,2));active--;
    return {catalog_variant_id:Number(path.match(/variants\/(\d+)/)[1]),techniques:[{technique:'dtg',selling_regions:[{name:'north_america',availability:'in stock'}]}]};
  }};
  assert.deepEqual(await checkStock(rows,provider),{'71':'available','12':'available','438':'available'});
  assert.ok(max<=4);for(const g of garments)assert.ok(paths.includes('/products/'+g.id));
  assert.equal((await checkStock([{...rows[1],provider_product_id:999}],provider))['12'],'unsupported');
  assert.equal((await checkStock([{...rows[1],provider_variant_id:'999'}],provider))['12'],'unsupported');
});

test('new garment colors have readable front and back ink and larger sizes validate',()=>{
  const d={line1:'Real words',line2:'Real human',icon_key:'soccer',font_key:'modern',shirt_color:'black',accent_color:'#22b8ff'};
  for(const color of Object.keys(shirtColors)){
    const design=validateDesign({...d,shirt_color:color});
    assert.ok(artwork(design).includes(printInk(color)));assert.ok(backArtwork(design).includes(printInk(color)));
  }
  assert.equal(printInk('sport-grey'),'#111111');assert.equal(printInk('forest-green'),'#FFFFFF');
  assert.deepEqual(shirtSizes.slice(-3),['3XL','4XL','5XL']);
  assert.throws(()=>validateDesign({...d,shirt_color:'unknown'}));
});

test('garment layouts reject a different product even when a variant ID is present',()=>{
  const areas={product_id:12,variant_printfiles:[{variant_id:505,placements:{front:1,back:1}}],printfiles:[{printfile_id:1,width:3600,height:4800,dpi:300}]};
  assert.throws(()=>garmentLayouts(areas,{},[505],71),/could not be verified/);
  assert.deepEqual(garmentLayouts(areas,{},[505],12),{505:{front:null,back:null}});
});

test('sign-in restores supported garment checkout destinations',()=>{
  const base='/checkout.html?revision=00000000-0000-4000-8000-000000000019';
  for(const style of [12,71,438])for(const size of ['M','3XL','4XL','5XL']){
    const path=base+'&size='+size+'&style='+style;
    assert.equal(safeNext(path),path);
    assert.equal(safeNext(path.replace('checkout','proof')),path.replace('checkout','proof'));
  }
  for(const suffix of ['&style=0','&style=0012','&style=12&style=71','&size=7XL','&next=https://example.invalid'])
    assert.equal(safeNext(base+suffix),'/account.html');
});
