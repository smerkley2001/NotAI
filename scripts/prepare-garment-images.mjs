import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {Resvg} from '@resvg/resvg-js';
import {PNG} from 'pngjs';
import {shirtColors,fabricColor} from '../src/garments.js';

const masks={
  front:'M145 151 C141 155 137 157 129 160 L91 181 Q76 187 69 199 L47 285 Q68 299 96 303 L103 280 C102 309 96 351 96 392 Q94 417 101 429 L112 435 Q117 447 130 452 Q180 465 230 452 L253 446 Q264 435 270 419 C278 390 278 353 275 325 L274 280 L279 301 Q310 297 335 283 L310 201 Q306 186 293 178 L226 146 C224 164 208 180 188 182 C166 184 150 172 145 151 Z',
  back:'M151 135 Q182 140 218 134 L247 147 Q282 163 296 173 Q306 185 312 211 L326 268 Q302 280 272 282 L271 267 C269 305 271 344 275 376 Q278 402 277 426 Q276 439 258 444 Q184 453 111 442 Q96 438 96 426 C101 401 100 385 98 361 Q99 316 99 280 L96 282 Q67 280 46 269 L68 195 Q74 178 83 171 Q118 151 151 135 Z'
};

const original=new Set(['black','charcoal','navy','white']);
const width=384,height=479;
function rgb(hex){return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));}
export async function prepareGarmentImages(out='dist/assets/garments'){
  await mkdir(out,{recursive:true});
  for(const side of ['front','back']){
    const base=PNG.sync.read(await readFile('shirt-white-'+side+'.png'));
    if(base.width!==width||base.height!==height)throw Error('Unexpected garment reference dimensions');
    const mask=PNG.sync.read(new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="${masks[side]}" fill="white"/></svg>`).render().asPng());
    for(const color of Object.keys(shirtColors)){
      if(original.has(color))continue;
      const target=rgb(fabricColor(color));
      const output=new PNG({width,height});
      base.data.copy(output.data);
      for(let i=0;i<base.data.length;i+=4){
        const alpha=mask.data[i+3]/255;
        if(!alpha)continue;
        // Preserve folds and shadows, tint the masked garment only.
        // Do not rely on a browser blend mode or canvas privacy setting.
        for(let channel=0;channel<3;channel++){
          const source=base.data[i+channel];
          output.data[i+channel]=Math.round(source*(1-alpha)+source*target[channel]/255*alpha);
        }
      }
      // Reject a silent no-op or an unexpected mask before any build is shipped.
      const chest=(240*width+192)*4;
      if(mask.data[chest+3]<250||!target.every((v,c)=>Math.abs(output.data[chest+c]-Math.round(base.data[chest+c]*v/255))<=1))throw Error('Incorrect garment color: '+color+' '+side);
      if(color==='red'&&!(output.data[chest]>output.data[chest+1]*3&&output.data[chest]>output.data[chest+2]*3))throw Error('Red garment is not red');
      await writeFile(out+'/'+color+'-'+side+'.png',PNG.sync.write(output));
    }
  }
}
