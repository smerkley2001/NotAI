// Wording for print remains single-line. Other messages have their own line and length rules.
export function visibleText(value){
  return typeof value==='string'&&!/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value)
    && /[^\p{Z}\p{M}\p{C}]/u.test(value);
}

const fields={
  profile:['Your name',200],
  gift:['Gift message',500,true,true],
  shirt:['Shirt story',1000,true,true],
  story:['Customer story',600,true],
  alias:['Public name',60,false,true],
  help:['Message',600,true],
  review:['Review note',300,true,true],
  decision:['Review note',300,true],
  idea:['Shirt idea',300,true],
  occasion:['Occasion',120,false,true]
};

export function customerText(field,value){
  const [name,limit,multiline,optional]=fields[field];
  const invalid=()=>Object.assign(Error(name+' must contain visible text without hidden formatting, up to '+limit+' characters.'),{status:400});
  if(typeof value!=='string')throw invalid();
  if(optional&&value==='')return '';
  const normalized=(multiline?value.replace(/\r\n?/g,'\n'):value).normalize('NFC');
  // Preserve intentional paragraph breaks. Reject control characters before trimming.
  // Joined names and emoji can legitimately need a selector or a joiner.
  // Ignore these only for this check, retaining the original sequence on save.
  const check=(multiline?normalized.replaceAll('\n',' '):normalized)
    .replace(/(?<=[\u2300-\u27ff\u2b00-\u2bff\u{1f000}-\u{1faff}])[\ufe0e\ufe0f]/gu,'')
    .replace(/(?<=[\u2300-\u27ff\u{1f000}-\u{1faff}])\u200d(?=[\u2300-\u27ff\u{1f000}-\u{1faff}])/gu,'')
    .replace(/(?<=[\u0620-\u06ff\u0900-\u0dff])[\u200c\u200d](?=[\u0620-\u06ff\u0900-\u0dff])/gu,'');
  if(!visibleText(check)||Array.from(normalized).length>limit)throw invalid();
  return normalized.trim();
}

// A plain text node preserves punctuation and line breaks, including in historical messages.
export function messageParagraph(value,cls){
  const node=document.createElement('p');
  node.className='customer-copy'+(cls?' '+cls:'');
  node.dir='auto';
  node.textContent=String(value??'');
  return node;
}
