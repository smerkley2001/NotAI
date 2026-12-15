import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {PNG} from 'pngjs';
import {shirtColors,fabricColor} from '../src/garments.js';
import {deriveMatte,recolor} from './garment-matte.mjs';

const original=new Set(['black','charcoal','navy','white']);
const width=384,height=479;
const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
export async function prepareGarmentImages(out='dist/assets/garments'){
  await mkdir(out,{recursive:true});
  for(const side of ['front','back']){
    const source=PNG.sync.read(await readFile('shirt-charcoal-'+side+'.png'));
    const reference=PNG.sync.read(await readFile('shirt-white-'+side+'.png'));
    const matte=deriveMatte(source,reference,side);
    for(const color of Object.keys(shirtColors)){
      if(original.has(color))continue;
      const target=rgb(fabricColor(color));
      const output=new PNG({width,height});
      output.data.set(recolor(source,matte,target));
      // Verify several garment regions, not just a central pixel, and
      // require all pixels beyond the matte to remain byte-identical.
      for(const [x,y] of [[192,240],[151,218],[226,218],[192,350],[192,405]]){
        const p=y*width+x,i=p*4;
        if(matte.alpha[p]<.99)throw Error('Incomplete garment matte: '+side);
        const observed=output.data.subarray(i,i+3);
        const scale=observed[target.indexOf(Math.max(...target))]/Math.max(...target);
        if(!(scale>.1&&scale<1.4)||!target.every((v,c)=>Math.abs(observed[c]-v*scale)<3))throw Error('Incorrect garment color: '+color+' '+side);
      }
      for(let p=0;p<width*height;p++){
        const i=p*4;
        if(output.data[i+3]!==source.data[i+3]||(!matte.alpha[p]&&[0,1,2].some(c=>output.data[i+c]!==source.data[i+c])))throw Error('Changed protected pixel: '+side);
      }
      await writeFile(out+'/'+color+'-'+side+'.png',PNG.sync.write(output));
    }
  }
}
