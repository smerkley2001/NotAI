// Pinned, openly licensed lettering shared by browser proofs and server print files.
import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
const families={modern:'arimo',classic:'tinos','tech-mono':'cousine',friendly:'lato',clean:'open-sans'};
const data={};
await mkdir('dist/assets/font-licenses',{recursive:true});
for(const [key,name] of Object.entries(families)) {
  data[key]={};
  for(const weight of [400,700]) {
    data[key][weight]=(await readFile(`node_modules/@fontsource/${name}/files/${name}-latin-${weight}-normal.woff`)).toString('base64');
  }
  await copyFile(`node_modules/@fontsource/${name}/LICENSE`,`dist/assets/font-licenses/${name}.txt`);
}
await writeFile('src/print-font-data.js','// Generated from pinned @fontsource packages. Do not edit.\nexport default '+JSON.stringify(data)+';\n');
