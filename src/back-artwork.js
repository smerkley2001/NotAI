import {printInk,fabricColor,blankImage} from './garments.js';
import QRCode from 'qrcode';
import {validateDesign} from './design-model.js';
import {lettering} from './print-lettering.js';
import {printedShirtAddress,shirtUrl} from './qr.js';
export const printSpec=Object.freeze({width_px:3000,height_px:3600,dpi:300,width_inches:10,height_inches:12});
export function backArtwork(design,token=null,{legacy=false,example=false,shortAddress=true,code=null}={}) {
  const d=validateDesign(design),ink=printInk(d.shirt_color);
  let qr='';
  if(token!==null||example) {
    const {modules}=QRCode.create(example?'https://www.notaijusti.com/try.html?example=scan':shirtUrl(token),{errorCorrectionLevel:'Q'});
    const cell=8,quiet=4,side=(modules.size+quiet*2)*cell,left=(1000-side)/2,top=350;
    qr=`<rect x="${left}" y="${top}" width="${side}" height="${side}" fill="#FFFFFF"/>`;
    let path='';
    for(let row=0;row<modules.size;row++)for(let col=0;col<modules.size;col++)if(modules.get(row,col)) {
      path+=`M${left+(col+quiet)*cell} ${top+(row+quiet)*cell}h${cell}v${cell}h-${cell}z`;
    }
    qr+=`<path fill="#000000" shape-rendering="crispEdges" d="${path}"/>`;
  } else {
    qr='<rect x="300" y="350" width="400" height="400" rx="12" fill="#FFFFFF"/>';
    qr+=lettering('Your unique QR',{size:34,y:490,fill:'#111111'});
    qr+=lettering('is created with',{size:34,y:540,fill:'#111111'});
    qr+=lettering('your order',{size:34,y:590,fill:'#111111'});
  }
  const address=!legacy&&shortAddress?(token!==null?printedShirtAddress(code):'notaijusti.com/s/••••-••••'):null;
  if(!legacy)return '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3600" viewBox="0 0 1000 1200"><title>Scan to make yours. '+(example?'Example QR':token?'Unique shirt QR':'QR assigned at order')+(address?' · '+(token!==null?address:'Shirt address assigned at order'):'')+'</title>'+
    lettering('Scan to make yours.',{weight:700,size:84,y:275,maxWidth:860,fill:ink})+qr+
    (address?lettering(address,{size:52,maxWidth:860,y:870,fill:ink}):lettering('notaijusti.com',{size:55,y:870,fill:ink}))+
    lettering('Inspire a qualifying order.',{size:36,y:960,fill:ink})+
    lettering('Earn $3 in store credit.',{size:36,y:1010,fill:ink})+'</svg>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="3600" viewBox="0 0 1000 1200"><title>Back design${token?'':' preview: QR assigned at order'}</title>`+
    lettering('LIKE THE SHIRT?',{weight:700,size:70,y:270,width:800,fill:ink})+qr+
    lettering('Make yours.',{weight:700,size:62,y:850,fill:ink})+
    lettering('notaijusti.com',{size:38,y:930,fill:ink})+
    lettering('Earn $3 when your shirt inspires an order.',{size:26,y:1020,fill:ink})+'</svg>';
}
