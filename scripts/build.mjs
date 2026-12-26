import { build } from 'esbuild';
import './prepare-print-fonts.mjs';
import {prepareGarmentImages} from './prepare-garment-images.mjs';
import { mkdir, copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
if(process.env.SUPABASE_PUBLISHABLE_KEY&&!process.env.SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_'))throw new Error('Only a publishable Supabase key may enter the browser build.');
await mkdir('dist/assets', { recursive:true });
await prepareGarmentImages();
await build({entryPoints:['src/help.js','src/collection-page.js','src/account.js','src/designer.js','src/dashboard.js','src/customer.js','src/sizes.js','src/fulfillment.js','src/wearer.js','src/try.js','src/navigation.js','src/editor-ui.js','src/owner.js','src/owner-access.js','src/owner-occasions.js','src/occasions.js','src/finances.js','src/growth-pages.js'],bundle:true,minify:true,format:'esm',outdir:'dist/assets',target:['es2022'],define:{__NOTAI_ACCOUNT_WRITES__:JSON.stringify(process.env.VERCEL_ENV!=='preview'||(process.env.NOTAI_PREVIEW_WRITES==='true'&&Boolean(process.env.SUPABASE_URL)&&process.env.SUPABASE_URL!=='https://dompwdardnqvmoncawrk.supabase.co'&&Boolean(process.env.SUPABASE_PUBLISHABLE_KEY))),__PUBLIC_SUPABASE_URL__:JSON.stringify(process.env.SUPABASE_URL||'https://dompwdardnqvmoncawrk.supabase.co'),__PUBLIC_SUPABASE_KEY__:JSON.stringify(process.env.SUPABASE_PUBLISHABLE_KEY||'sb_publishable_1pNxNX-UvYcKA86KOVvZyA_r9BpoyJ3')}});
// Keep the original parser order and stylesheet precedence without allowing inline scripts.
for(const file of await readdir('.')){
  if(['Index.html','index-3.html'].includes(file))continue;
  if(file.endsWith('.html')){
    let html=await readFile(file,'utf8');
    const page=file.slice(0,-5);
    let count=0;
    for(const block of html.matchAll(/<(script|style)>([\s\S]*?)<\/\1>/gi)){
      const script=block[1].toLowerCase()==='script';
      const path='/assets/'+page+'-page-'+(++count)+(script?'.js':'.css');
      await writeFile('dist'+path,block[2]);
      html=html.replace(block[0],script?'<script src="'+path+'"></script>':'<link rel="stylesheet" href="'+path+'">');
    }
    html=html.replace('</head>',"<link rel='stylesheet' href='/assets/mockup.css'><link rel='stylesheet' href='/assets/navigation.css'><link rel='stylesheet' href='/assets/theme.css'><script type='module' src='/assets/navigation.js'></script></head>");
    await writeFile('dist/'+file,html);
  }else if(file.endsWith('.png'))await copyFile(file,'dist/'+file);
}
await copyFile('assets/occasions.css','dist/assets/occasions.css');
await copyFile('assets/account.css','dist/assets/account.css');

await copyFile('assets/navigation.css','dist/assets/navigation.css');

await copyFile('assets/theme.css','dist/assets/theme.css');

await mkdir('dist/assets/fonts',{recursive:true});
await copyFile('assets/fonts/space-grotesk-bold.ttf','dist/assets/fonts/space-grotesk-bold.ttf');
await copyFile('assets/fonts/OFL.txt','dist/assets/fonts/OFL.txt');

await copyFile('assets/editor.css','dist/assets/editor.css');

await copyFile('assets/mockup.css','dist/assets/mockup.css');

if(process.env.PRINTFUL_VERIFY_ON_BUILD==='true') {
  const {verifyPrintful}=await import('./verify-printful.mjs');
  const store=await verifyPrintful();
  console.log(`Printful connection verified: ${store.name} (store ${store.id}).`);
  if(process.env.VERCEL_ENV==='production'){
    const {verifyLaunchConfiguration}=await import('./verify-printful.mjs');
    await verifyLaunchConfiguration();
    console.log('Verified order and webhook permissions and front/back print areas for all six launch sizes.');
  }
}
if(process.env.VERCEL_ENV==='production'&&process.env.NOTAI_VERIFY_COLOR_CATALOG==='true'){
  const {verifyShirtColors}=await import('./verify-shirt-colors.mjs');
  await verifyShirtColors();
  if(process.env.NOTAI_VERIFY_SHIRT_STYLES==='true'){
    const {verifyShirtStyles}=await import('./verify-shirt-styles.mjs');
    await verifyShirtStyles();
  }
}

// Optional release check with a fixed fictional idea and no shop or customer access.
if(process.env.VERCEL_ENV==='production'&&process.env.VERIFY_AI_ON_BUILD==='gpt-6-luna'){
  const {wordingInput,generateWording}=await import('../lib/wording.js');
  const model=process.env.NOTAI_WRITING_MODEL?.trim();
  if(model!==process.env.VERIFY_AI_ON_BUILD||!process.env.OPENAI_API_KEY||process.env.NOTAI_AI_WRITING_ENABLED!=='true')
    throw new Error('Check the writing model and production AI configuration.');
  const input=wordingInput({idea:'Soccer dad who likes puns',font_key:'modern'});
  const start=performance.now();
  const {usage}=await generateWording(input,model);
  console.log('AI verified wording',Math.round(performance.now()-start),'ms. AI tokens in/out',Number(usage?.input_tokens),Number(usage?.output_tokens));
}
