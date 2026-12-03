import {placements,issue} from './printful.js';

function httpsImage(value){
  try{
    const url=new URL(value);
    return url.protocol==='https:'&&!url.username&&!url.password?url.href:null;
  }catch{return null;}
}
function fit(template,position){
  const t=template;
  if(!t||![t.template_width,t.template_height,t.print_area_width,t.print_area_height].every(n=>Number.isFinite(n)&&n>0)||
     ![t.print_area_top,t.print_area_left].every(Number.isFinite)||typeof t.is_template_on_front!=='boolean')return null;
  const image=httpsImage(t.image_url),background=httpsImage(t.background_url);
  if(!image||(t.background_url&&!background))return null;
  return {image,background,color:/^#[0-9a-f]{3,8}$/i.test(t.background_color)?t.background_color:null,
    overlay:t.is_template_on_front,aspect:t.template_width/t.template_height,
    left:100*(t.print_area_left+t.print_area_width*position.left/position.area_width)/t.template_width,
    top:100*(t.print_area_top+t.print_area_height*position.top/position.area_height)/t.template_height,
    width:100*t.print_area_width*position.width/position.area_width/t.template_width,
    height:100*t.print_area_height*position.height/position.area_height/t.template_height};
}
export function garmentLayouts(catalog,templates,variants,productId=71){
  if(catalog?.product_id!==productId)throw issue('The Printful garment could not be verified.');
  const result={};
  for(const variant of variants){
    const positions=placements(catalog,variant);
    const refs=templates?.variant_mapping?.find(v=>v.variant_id===variant)?.templates||[];
    const files=catalog.variant_printfiles.find(v=>v.variant_id===variant).placements;
    const sides={};
    for(const side of ['front','back']){
      const ref=refs.find(r=>r.placement===side);
      const template=templates?.templates?.find(t=>t.template_id===ref?.template_id&&t.printfile_id===files[side]);
      sides[side]=fit(template,positions[side]);
    }
    result[variant]=sides;
  }
  return result;
}
