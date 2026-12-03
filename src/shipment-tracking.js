const carrierPages=new Map([
  ['ups','https://www.ups.com/track?tracknum='],
  ['usps','https://tools.usps.com/go/TrackConfirmAction?tLabels='],
  ['fedex','https://www.fedex.com/fedextrack/?trknbr=']
]);

// Prefer the supplied secure package link, including links for regional carriers.
export function packageTrackingUrl(shipment,{allowHttp=false}={}){
  let legacy=null;
  try{
    const url=new URL(shipment.tracking_url);
    if(!url.username&&!url.password){
      if(url.protocol==='https:')return url.href;
      if(allowHttp&&url.protocol==='http:')legacy=url.href;
    }
  }catch{}
  const carrier=String(shipment.carrier||'').trim().toLowerCase();
  const number=String(shipment.tracking_number||'').trim();
  const base=carrierPages.get(carrier);
  return base&&number?base+encodeURIComponent(number):legacy;
}
