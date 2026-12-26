// Build-only prompts with no customer session, storage or production designs.
import {wordingInput,generateWording} from '../lib/wording.js';

export const examples=[
  {id:'soccer',input:{idea:'Soccer dad who likes puns',font_key:'modern'},
   themes:[/\b(?:soccer|football|goal\w*|kick\w*|pitch|sidelines?|cleats?)\b/i,/\b(?:dad\w*|father\w*|papa|parent\w*)\b/i]},
  {id:'occasion',input:{idea:'I love baking Christmas cookies for my family',occasion:'Christmas',font_key:'classic'},
   themes:[/\b(?:bake\w*|baking|cookies?|oven|dough|gingerbread|sugar|flour|frosting|icing)\b/i,/\b(?:christmas|santa|holiday\w*|xmas|merry|festive|jingle\w*|elves|noel|sleigh\w*|reindeer)\b/i]},
];
export function onTopic(example,suggestions){
  const phrases=suggestions.map(s=>s.line1+' '+s.line2);
  return phrases.length===3&&example.themes.every(theme=>phrases.some(p=>theme.test(p)))&&
    phrases.every(p=>example.themes.some(theme=>theme.test(p)));
}

export async function checkWording(model){
  if(model!=='gpt-6-luna')throw Error('Check the production writing model.');
  const scores=[];
  for(const name of ['gpt-5.4-mini',model]){
    let passed=0;
    for(const example of examples){
      const start=performance.now();
      const {suggestions}=await generateWording(wordingInput(example.input),name);
      const ok=onTopic(example,suggestions);
      if(ok)passed++;
      console.log('Wording check',name,example.id,ok?'pass':'fail',Math.round(performance.now()-start)+'ms');
    }
    scores.push(passed);
    console.log('Wording accuracy',name,passed+'/'+examples.length);
  }
  if(scores[1]!==examples.length||scores[1]<scores[0])throw Error('Wording comparison failed. Release blocked.');
}
