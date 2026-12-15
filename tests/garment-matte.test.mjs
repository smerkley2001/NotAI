import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PNG} from 'pngjs';
import {deriveMatte,recolor} from '../scripts/garment-matte.mjs';
import {prepareGarmentImages} from '../scripts/prepare-garment-images.mjs';
import {fabricColor} from '../src/garments.js';

test('all generated model colors preserve non-garment pixels and cover actual garment edges',async()=>{
  const output=await mkdtemp(join(tmpdir(),'notai-garment-'));
  try{
    await prepareGarmentImages(output);
    for(const side of ['front','back']){
      const src=PNG.sync.read(await readFile('shirt-charcoal-'+side+'.png'));
      const white=PNG.sync.read(await readFile('shirt-white-'+side+'.png'));
      const m=deriveMatte(src,white,side);
      const points=side==='front'
        ? {garment:[[140,156],[230,156],[80,296],[300,282],[192,450],[115,430]],protected:[[20,250],[192,110],[70,340],[310,340],[192,465],[192,155]]}
        : {garment:[[155,140],[216,141],[70,265],[300,265],[192,442],[260,423]],protected:[[20,250],[192,110],[70,320],[310,320],[192,465],[192,130]]};
      for(const [x,y] of points.garment)assert.ok(m.alpha[y*384+x]>.85,side+' missing fabric '+x+','+y);
      for(const [x,y] of points.protected)assert.equal(m.alpha[y*384+x],0,side+' protected '+x+','+y);
      assert.ok(m.alpha.some(a=>a>0&&a<1),'antialiased transition exists');
      for(const color of ['red','royal','forest-green','sport-grey']){
        const target=[1,3,5].map(i=>parseInt(fabricColor(color).slice(i,i+2),16));
        const actual=PNG.sync.read(await readFile(join(output,color+'-'+side+'.png')));
        assert.equal(actual.width,384);assert.equal(actual.height,479);
        assert.deepEqual(actual.data,Buffer.from(recolor(src,m,target)));
        for(const [x,y] of points.protected){const i=(y*384+x)*4;assert.deepEqual(actual.data.subarray(i,i+4),src.data.subarray(i,i+4));}
      }
    }
  }finally{await rm(output,{recursive:true,force:true});}
});
