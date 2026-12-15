import test from 'node:test';import assert from 'node:assert/strict';
import {inspiration,searchInspiration,inspirationCategories} from '../src/inspiration-data.js';
import {designGuidance,contrast} from '../src/design-quality.js';
import {validateDesign} from '../src/design-model.js';
import {validatePrintText,textWidth} from '../src/print-lettering.js';
test('every inspiration is valid production artwork and searchable',()=>{
 assert.equal(inspiration.length,24);assert.equal(inspirationCategories.length,8);
 for(const row of inspiration){const d=validateDesign({...row,shirt_color:'black',accent_color:'#22b8ff',font_key:'modern'});validatePrintText(d);}
 assert.equal(searchInspiration('Pets').length,3);assert.equal(searchInspiration('','soccer').length,1);
});
test('guidance detects low contrast and condensed lines without altering the design',()=>{
 assert.equal(contrast('#ffffff','#000000'),21);
 const d={shirt_color:'red',accent_color:'#e63946',font_key:'modern',line1:'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',line2:'Hello'};
 const old=JSON.stringify(d),g=designGuidance(d,textWidth);
 assert.ok(g.lowContrast);assert.ok(g.lines.some(l=>l.line===1));assert.equal(JSON.stringify(d),old);
 assert.ok(g.suggestions.every(c=>contrast('#d0071e',c)>=4.5));
});
