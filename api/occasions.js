import {publicPreview,publicCatalog} from '../lib/landing-occasion.js';
import {shirtColors} from '../src/garments.js';
import {validateUploadedSymbol} from '../lib/occasion-image.js';
import {db,noStore,respondError,validUuid} from '../lib/server.js';
import {owner,merchantWrites} from '../lib/shop.js';
import {dateValid} from '../lib/finance.js';
import {icons} from '../src/design-model.js';
import {validatePrintText} from '../src/print-lettering.js';

const fields='id,slug,name,description,status,event_date,featured,featured_from,featured_to,order_from,order_to,colors,symbols,starters,garment_colors,version';
const summaryFields='id,slug,name,description,status,event_date,featured,featured_from,featured_to,order_from,order_to,colors,garment_colors,version,preview:starters->0';
const slugPattern=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const hex=/^#[a-fA-F0-9]{6}$/;
const blankColors=Object.keys(shirtColors);
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
function field(value,max,label,optional=false){
  if(typeof value!=='string'||(!optional&&!value.trim())||Array.from(value).length>max)throw problem('Check '+label+'.');
  return value.trim();
}
function array(value,limit,label){
  if(!Array.isArray(value)||value.length>limit)throw problem('Check '+label+'.');
  return value;
}
function unique(values,label){
  if(new Set(values).size!==values.length)throw problem('Remove the duplicate '+label+'.');
  return values;
}
export function occasionValues(body){
  const value={name:field(body.name,80,'the occasion name'),slug:field(body.slug,64,'the permanent link'),description:field(body.description,500,'the introduction',true),status:body.status,featured:body.featured};
  if(!slugPattern.test(value.slug))throw problem('Use lowercase letters, numbers and single hyphens for the permanent link.');
  if(!['draft','published','archived'].includes(value.status)||typeof value.featured!=='boolean')throw problem('Choose the publication settings.');
  for(const key of ['event_date','featured_from','featured_to','order_from','order_to']){
    if(body[key]!=null&&body[key]!==''&&!dateValid(body[key]))throw problem('Check the occasion dates.');
    value[key]=body[key]||null;
  }
  for(const [a,b] of [['featured_from','featured_to'],['order_from','order_to']])if(value[a]&&value[b]&&value[a]>value[b])throw problem('An end date must fall on or after its start date.');
  value.colors=unique(array(body.colors,12,'the accent palette').map(color=>{
    if(typeof color!=='string'||!hex.test(color))throw problem('Choose a valid accent color.');return color.toUpperCase();
  }),'accent color');
  value.garment_colors=unique(array(body.garment_colors,blankColors.length,'the garment colors'),'garment color');
  if(!value.garment_colors.length||!value.garment_colors.every(color=>blankColors.includes(color)))throw problem('Select at least one supported garment color.');
  value.symbols=array(body.symbols,12,'the symbols').map(s=>{
    const key=field(s?.key,64,'the symbol key'),label=field(s.label,60,'the symbol name');
    if(!slugPattern.test(key))throw problem('Choose a valid symbol key.');
    if(s.image==null){if(!Object.hasOwn(icons,key)&&key!=='tree')throw problem('Select an existing symbol or upload a PNG.');return {key,label,image:null};}
    if(Object.hasOwn(icons,key)||key==='tree')throw problem('Custom artwork needs its own symbol key.');
    try{return {key,label,image:validateUploadedSymbol(s.image)};}catch(error){throw problem(error.message);}
  });
  const keys=unique(value.symbols.map(s=>s.key),'symbol');
  value.starters=array(body.starters,12,'the starting designs').map(s=>{
    const item={name:field(s?.name,80,'the starting design name'),line1:field(s.line1,32,'the first line',true),line2:field(s.line2,32,'the second line',true),icon_key:s.icon_key,accent_color:s.accent_color};
    if(!keys.includes(item.icon_key)||typeof item.accent_color!=='string'||!hex.test(item.accent_color)||!value.colors.includes(item.accent_color.toUpperCase()))throw problem('Choose a collection symbol and palette color for each starting design.');
    validatePrintText({...item,font_key:'modern'});
    item.accent_color=item.accent_color.toUpperCase();return item;
  });
  if(value.status==='published'&&(!value.colors.length||!keys.length||!value.starters.length))throw problem('Add an accent, a symbol and a starting design before publishing.');
  return value;
}

export default async function handler(req,res){
  noStore(res);
  try{
    if(req.method==='GET'){
      const manage=req.query?.manage==='1',slug=req.query?.slug;
      if(manage)await owner(req);
      else if(publicPreview()){
        const data=await publicCatalog(slug);
        if(!data)throw problem('This occasion is unavailable.',404);
        return res.status(200).json(data);
      }
      let query=db().from('occasions').select(slug!=null?fields:summaryFields);
      if(slug!=null){
        if(typeof slug!=='string'||slug.length>64||!slugPattern.test(slug))throw problem('Invalid occasion link.');
        if(!manage)query=query.in('status',['published','archived']);
        const result=await query.eq('slug',slug).maybeSingle();
        if(result.error)throw result.error;
        if(!result.data)throw problem('This occasion is unavailable.',404);
        return res.status(200).json({occasion:result.data});
      }
      if(!manage)query=query.eq('status','published');
      const rows=await query.order('name').order('id');
      if(rows.error)throw rows.error;
      const occasions=rows.data.map(({preview,...summary})=>({
        ...summary,starters:preview&&Object.hasOwn(icons,preview.icon_key)?[preview]:[]
      }));
      if(!manage)return res.status(200).json({occasions});
      const sales=await db().rpc('occasion_sales');
      if(sales.error)throw sales.error;
      return res.status(200).json({occasions,sales:sales.data});
    }
    if(req.method!=='POST'){res.setHeader('Allow','GET, POST');return res.status(405).end();}
    await owner(req);merchantWrites();
    const b=typeof req.body==='string'?JSON.parse(req.body):req.body;
    if(!b||typeof b!=='object')throw problem('Check the occasion details.');
    const values=occasionValues(b),store=db().from('occasions');
    let write;
    if(b.id!=null){
      if(!validUuid(b.id)||!Number.isSafeInteger(b.version)||b.version<1)throw problem('Reload this occasion before saving.');
      delete values.slug;
      write=store.update(values).eq('id',b.id).eq('version',b.version);
    }else write=store.insert(values);
    const r=await write.select(fields).maybeSingle();
    if(r.error?.code==='23505')throw problem('That permanent link already exists. Choose a different link.',409);
    if(r.error)throw r.error;
    if(!r.data)throw problem('Another owner saved changes. Reload the occasion and review the latest version.',409);
    return res.status(200).json({occasion:r.data});
  }catch(e){respondError(res,e);}
}

