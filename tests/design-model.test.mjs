import test from 'node:test';import assert from 'node:assert/strict';
import {validateDesign,validateName,validateWording} from '../src/design-model.js';
const design={line1:'Hello',line2:'Human',icon_key:'soccer',font_key:'modern',shirt_color:'black',accent_color:'#22b8ff'};
test('saved personalization validates supported choices and Unicode length',()=>{assert.deepEqual(validateDesign(design),design);assert.doesNotThrow(()=>validateDesign({...design,line1:'😀'.repeat(32)}));assert.throws(()=>validateDesign({...design,line1:'😀'.repeat(33)}));for(const change of [{font_key:'unknown'},{icon_key:'<script>'},{shirt_color:'unsupported-color'},{accent_color:'javascript:alert(1)'},{line1:null}])assert.throws(()=>validateDesign({...design,...change}));});
test('design names reject blank and overlong values',()=>{assert.equal(validateName(' Idea '),'Idea');assert.throws(()=>validateName(' '));assert.throws(()=>validateName('x'.repeat(121)));});

test('visible wording, international names and a genuinely optional second line',()=>{
  for(const name of ['L’été à Montréal','東京 – José & Ella','O’Neil #2','ليلى','नमस्ते'])assert.equal(validateName(name),name);
  for(const value of [' ','\u00a0','\u0301','\u2800','\u3164','\u200b','a\u202eb','\nHello','word\t','\u00ad','\u2066Hi','\ufe0f']){
    assert.throws(()=>validateName(value));
    for(const key of ['line1','line2'])assert.throws(()=>validateWording({...design,[key]:value}));
  }
  assert.throws(()=>validateWording({...design,line1:''}));
  assert.doesNotThrow(()=>validateWording({...design,line1:'It’s me!',line2:''}));
});
