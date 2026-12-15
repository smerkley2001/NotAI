import {compareVariantSizes} from './design-model.js';

// Compare flat garments in inches, never body measurements. Width breaks ties.
export function matchFit(rows,width,length){
  if(![width,length].every(n=>Number.isFinite(n)&&n>0))return null;
  const matches=[];
  for(const row of [...rows].sort(compareVariantSizes)){
    const m=row.measurements||{};
    const w=Number(m['Width (in)']??m['Chest width (in)']),l=Number(m['Length (in)']);
    if(![w,l].every(n=>Number.isFinite(n)&&n>0))continue;
    matches.push({row,w,l,dw:w-width,dl:l-length,score:Math.hypot(w-width,l-length)});
  }
  if(!matches.length)return null;
  const best=matches.reduce((a,b)=>b.score<a.score||b.score===a.score&&Math.abs(b.dw)<Math.abs(a.dw)?b:a);
  const i=matches.indexOf(best);
  return {best,smaller:matches[i-1],larger:matches[i+1],outside:Math.abs(best.dw)>2||Math.abs(best.dl)>2};
}
