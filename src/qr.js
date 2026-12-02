import QRCode from 'qrcode';
export const canonicalOrigin='https://notaijusti.com';
export const shirtTokenPattern=/^[a-f0-9]{32}$/;
export const shirtCodePattern=/^[2-9A-HJ-NP-Z]{4}-?[2-9A-HJ-NP-Z]{4}$/i;
export function printedShirtAddress(code){
  if(typeof code!=='string'||!shirtCodePattern.test(code))throw new Error('Missing or invalid printed shirt code');
  const raw=code.replace('-','').toUpperCase();
  return new URL(canonicalOrigin).host+'/s/'+raw.slice(0,4)+'-'+raw.slice(4);
}
export function shirtUrl(token){if(!shirtTokenPattern.test(token))throw new Error('Invalid shirt token');return canonicalOrigin+'/s/'+token;}
export async function qrSvg(token){return QRCode.toString(shirtUrl(token),{type:'svg',errorCorrectionLevel:'Q',margin:4,color:{dark:'#000000',light:'#FFFFFF'}});}
export async function qrPng(token){return QRCode.toDataURL(shirtUrl(token),{errorCorrectionLevel:'Q',margin:4,width:1024,color:{dark:'#000000',light:'#FFFFFF'}});}
export function download(data,name,type='image/svg+xml'){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
