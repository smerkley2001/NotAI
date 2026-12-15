// Derive a precise, antialiased garment matte from the existing matched charcoal/white photographs.
// This module is build-only. No browser pixel manipulation or external image service.
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const luma=(r,g,b)=>.2126*r+.7152*g+.0722*b;
export function deriveMatte(source,reference,side){
  const {width:w,height:h,data:d}=source,other=reference.data,n=w*h;
  if(w!==384||h!==479||reference.width!==w||reference.height!==h||!['front','back'].includes(side))throw Error('Unexpected reference geometry');
  const candidate=new Uint8Array(n),core=new Uint8Array(n);
  // Both images depict the same composition. A dark, neutral region that
  // becomes light in the white reference is strong evidence of fabric.
  // Geometry bounds exclude hair and the lower part of the jeans.
  const bounds=side==='front'?[42,340,145,457]:[42,330,134,448];
  for(let y=bounds[2];y<=bounds[3];y++)for(let x=bounds[0];x<=bounds[1];x++){
    const p=y*w+x,i=p*4,r=d[i],g=d[i+1],b=d[i+2],delta=luma(other[i]-r,other[i+1]-g,other[i+2]-b);
    if(Math.max(r,g,b)<=138&&Math.max(r,g,b)-Math.min(r,g,b)<=30&&delta>=36)candidate[p]=1;
  }
  // Only the connected torso component may be recolored. The same dark
  // tones may also occur in hair, hand shadows or denim.
  const seed=240*w+192,queue=new Int32Array(n);
  if(!candidate[seed])throw Error('Garment seed is missing');
  let head=0,tail=0;core[seed]=1;queue[tail++]=seed;
  while(head<tail){
    const p=queue[head++],x=p%w,y=(p/w)|0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
      const q=p+dy*w+dx;
      if(candidate[q]&&!core[q]){core[q]=1;queue[tail++]=q;}
    }
  }
  // Fill tiny internal holes, but never bridge the neckline or openings.
  const solid=core.slice();
  for(let y=bounds[2]+2;y<bounds[3]-1;y++)for(let x=bounds[0]+2;x<bounds[1]-1;x++){
    const p=y*w+x;if(core[p])continue;
    if((core[p-2]||core[p-1])&&(core[p+2]||core[p+1])&&(core[p-2*w]||core[p-w])&&(core[p+2*w]||core[p+w]))solid[p]=1;
  }
  // The trimap retains a two-pixel unknown band on both sides of the
  // detected edge. Do not erode the final matte: that leaves an untinted hem.
  const status=new Uint8Array(n),alpha=new Float32Array(n),fg=new Float32Array(n*3);
  let area=0;
  for(let y=bounds[2]-3;y<=bounds[3]+3;y++)for(let x=bounds[0]-3;x<=bounds[1]+3;x++){
    const p=y*w+x;let min=1,max=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){if(dx*dx+dy*dy>5)continue;const v=solid[p+dy*w+dx];min=Math.min(min,v);max=Math.max(max,v);}
    status[p]=min?2:max?1:0;
    if(min){alpha[p]=1;for(let c=0;c<3;c++)fg[p*3+c]=d[p*4+c];area++;}
  }
  function nearest(p,wanted){
    const x=p%w,y=(p/w)|0,points=[];
    for(let dy=-7;dy<=7;dy++)for(let dx=-7;dx<=7;dx++){
      if(!dx&&!dy||x+dx<0||x+dx>=w||y+dy<0||y+dy>=h)continue;
      const q=p+dy*w+dx,dist=dx*dx+dy*dy;
      if(dist<=49&&status[q]===wanted)points.push([dist,q]);
    }
    points.sort((a,b)=>a[0]-b[0]);
    if(!points.length)return null;
    let vals=[0,0,0],weight=0;
    for(const [dist,q] of points.slice(0,4)){const k=1/dist;weight+=k;for(let c=0;c<3;c++)vals[c]+=d[q*4+c]*k;}
    return vals.map(v=>v/weight);
  }
  for(let y=bounds[2]-3;y<=bounds[3]+3;y++)for(let x=bounds[0]-3;x<=bounds[1]+3;x++){
    const p=y*w+x;if(status[p]!==1)continue;
    const f=nearest(p,2),b=nearest(p,0);
    if(!f||!b){if(solid[p]){alpha[p]=1;for(let c=0;c<3;c++)fg[p*3+c]=d[p*4+c];}continue;}
    // Estimate how much of this mixed pixel is foreground fabric.
    let dot=0,sq=0;for(let c=0;c<3;c++){const v=f[c]-b[c];dot+=(d[p*4+c]-b[c])*v;sq+=v*v;}
    let a=sq>225?clamp(dot/sq):solid[p]?1:0;
    if(!solid[p]&&a<.04)a=0;
    if(solid[p]&&a>.96)a=1;
    alpha[p]=a;
    for(let c=0;c<3;c++)fg[p*3+c]=a===1?d[p*4+c]:f[c];
  }
  if(area<40000||area>85000||alpha[seed]<.99)throw Error('Unexpected garment matte area: '+area);
  return {alpha,fg,area};
}

export function recolor(source,matte,target){
  const out=new Uint8Array(source.data),{alpha,fg}=matte;
  // Charcoal is a neutral reference with real folds and texture. Map its
  // midtone to the requested swatch, keeping restrained natural highlights.
  for(let p=0;p<alpha.length;p++){
    const a=alpha[p];if(a<=0)continue;const i=p*4,j=p*3;
    const light=luma(fg[j],fg[j+1],fg[j+2]);
    const ratio=Math.pow((light+5)/77,.86);
    const shade=ratio<=1?ratio:1+.28*(1-Math.exp(-(ratio-1)/.28));
    for(let c=0;c<3;c++){
      const replacement=clamp(target[c]*shade,0,255);
      // Replace only the estimated foreground contribution, preserving the
      // original background/skin/denim contribution at antialiased edges.
      out[i+c]=Math.round(clamp(source.data[i+c]+a*(replacement-fg[j+c]),0,255));
    }
  }
  return out;
}
