import test from 'node:test';
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {artwork} from '../src/proof.js';
import {renderFront} from '../lib/print-renderer.js';
import {validateUploadedSymbol} from '../lib/occasion-image.js';

const basic={line1:'All is calm',line2:'All is bright',icon_key:'star',font_key:'modern',shirt_color:'black',accent_color:'#12ad70'};
const collection={id:'44eaef0c-3abc-418f-a0e2-8a124bd2e5c2',version:2,name:'Christmas',slug:'christmas'};
function imageWithColor(r,g,b,a){
  const img=new PNG({width:4,height:4});
  for(let i=0;i<img.data.length;i+=4)img.data.set([r,g,b,a],i);
  return 'data:image/png;base64,'+PNG.sync.write(img).toString('base64');
}
test('the approved image is embedded in the front proof and actually printed at its original color',()=>{
  const image=imageWithColor(56,78,201,255);
  const d={...basic,occasion:{...collection,symbol:{key:'my-gift',label:'Gift',image}}};
  assert.equal(validateUploadedSymbol(image),image);
  const {svg,png}=renderFront(d);
  assert.equal(svg.toString(),artwork(d));
  assert.ok(svg.toString().includes(image));
  const printed=PNG.sync.read(png),offset=(2475*printed.width+1500)*4;
  assert.deepEqual([...printed.data.subarray(offset,offset+4)],[56,78,201,255]);
  assert.throws(()=>validateUploadedSymbol(imageWithColor(0,0,0,0)),/no printable pixels/);
  assert.throws(()=>validateUploadedSymbol(image.slice(0,-8)));
});
test('collection attribution alone preserves ordinary artwork, and the Christmas tree uses the chosen ink',()=>{
  assert.equal(artwork({...basic,occasion:collection}),artwork(basic));
  const tree=artwork({...basic,occasion:collection,icon_key:'tree'});
  assert.ok(tree.includes('m50 27-19 23'));
  assert.ok(tree.includes(basic.accent_color));
});
