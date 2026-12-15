import {fabricColor,printInk} from './garments.js';
// sRGB contrast is a screen-based readability heuristic, not a guarantee of print color.
export function contrast(a,b){
 const luminance=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
 const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
export const guidancePalette=Object.freeze(['#22b8ff','#ff4fa3','#8b5cf6','#20c997','#ff8a00','#e63946','#f5c542','#f8f9fa','#111111']);
export function designGuidance(d,measure){
 const fabric=fabricColor(d.shirt_color),ratio=contrast(fabric,d.accent_color);
 const suggestions=guidancePalette.filter(c=>c.toLowerCase()!==d.accent_color.toLowerCase()&&contrast(fabric,c)>=4.5).sort((a,b)=>contrast(fabric,b)-contrast(fabric,a)).slice(0,4);
 const lines=[d.line1,d.line2].map((value,i)=>({line:i+1,scale:value.trim()?Math.min(1,800/Math.max(1,measure(value,d.font_key,400,65))):1})).filter(x=>x.scale<.8);
 return {lowContrast:ratio<3,ratio,suggestions,lines,inkContrast:contrast(fabric,printInk(d.shirt_color))};
}
