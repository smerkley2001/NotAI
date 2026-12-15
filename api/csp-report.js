// Browser diagnostics can include link tokens, referrers and customer content.
// Retain only fixed category labels, never URLs, code samples, headers or the raw report.
const directives=new Set(['default-src','script-src','script-src-elem','script-src-attr','style-src','style-src-elem',
  'style-src-attr','connect-src','font-src','img-src','media-src','frame-src','frame-ancestors','worker-src','object-src','base-uri','form-action']);
const labels=new Set(['inline','eval','data','blob','wasm-eval']);
const recent=new Map();
function record(body){
  if(!body||body.disposition!=='report')return;
  const rule=body.effectiveDirective??body['effective-directive'];
  if(!directives.has(rule))return;
  const blocked=body.blockedURL??body['blocked-uri'];
  const kind=labels.has(blocked)?blocked:'resource';
  const key=rule+'/'+kind,minute=Math.floor(Date.now()/60000);
  if(recent.get(key)===minute)return;
  recent.set(key,minute);
  console.warn('NotAI CSP report-only',rule,kind);
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}
  const mime=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase();
  if(!['application/csp-report','application/reports+json'].includes(mime))return res.status(415).end();
  if(Number(req.headers['content-length'])>32768)return res.status(413).end();
  let value;
  try{
    value=req.body;
    if(value==null){
      const chunks=[];let total=0;
      for await(const part of req){
        total+=Buffer.byteLength(part);
        if(total>32768)return res.status(413).end();
        chunks.push(Buffer.from(part));
      }
      value=Buffer.concat(chunks);
    }
    if(Buffer.isBuffer(value))value=value.toString('utf8');
    if(typeof value==='string'){
      if(Buffer.byteLength(value)>32768)return res.status(413).end();
      value=JSON.parse(value);
    }
  }catch{return res.status(400).end();}
  if(mime==='application/csp-report')record(value?.['csp-report']);
  else if(Array.isArray(value)){
    for(const report of value.slice(0,20))if(report?.type==='csp-violation')record(report.body);
  }
  return res.status(204).end();
}
