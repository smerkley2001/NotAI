import {canonicalOrigin} from './server.js';
import {escapeHtml} from './markup.js';
import {collectionPath,templates} from '../src/collections.js';

// Only these static pages belong in search. New account and owner screens
// stay out unless explicitly added here.
const pages=new Map([
  ['/','Design a custom T-shirt with your own two lines, colors and symbol. Preview the front and back, then order one for yourself or as a gift.'],
  ['/occasions.html','Browse personalized T-shirt ideas for special occasions. Design a surprise gift or invite someone to choose their own words, color and size.'],
  ['/sizes.html','Measure a favorite T-shirt and compare its width and length with the size charts for each shirt style.'],
  ['/help.html','Find delivery estimates, tracking information, return policies and help with a custom T-shirt order.'],
  ['/stories.html','Explore the shirts and personal stories customers have chosen to share with Not AI, Just I.'],
  ['/try.html','Try the shirt designer without signing in. Keep drafts in this browser and explore sample orders, gifts and QR scans.']
]);

export function searchMetadata(file,html){
  const path=file==='index.html'?'/':'/'+file;
  if(!pages.has(path)){
    // Preserve stricter directives such as noindex,nofollow.
    if(/<meta\s+name=["']robots["'][^>]*\bnoindex\b/i.test(html))return '';
    return '<meta name="robots" content="noindex">';
  }
  return `<link rel="canonical" href="${canonicalOrigin+path}"><meta name="description" content="${escapeHtml(pages.get(path))}">`;
}

export function sitemapXml(occasions){
  // An archived collection retires its built-in URL. A draft never overrides it.
  const slugs=new Set(templates.map(t=>t.slug));
  for(const {slug,status,starter} of occasions){
    if(!slug||slug.length>64||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))continue;
    if(status==='published'&&starter)slugs.add(slug);
    else if(status==='archived'||status==='published')slugs.delete(slug);
  }
  const paths=Array.from(pages.keys()).concat([...slugs].sort().map(collectionPath));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    +paths.map(path=>`  <url><loc>${escapeHtml(canonicalOrigin+path)}</loc></url>\n`).join('')+'</urlset>\n';
}
