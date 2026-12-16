// Only the caller's explicit public link, invitation or tracking number is shared.
export function shareActions({shareLabel,copyLabel,text='',url='',copied}){
  const group=document.createElement('div');
  group.className='card-actions share-actions';
  const status=document.createElement('span');
  status.className='meta';status.setAttribute('role','status');
  const value=[text,url].filter(Boolean).join(' ');
  let manual;
  function selectValue(){
    if(!manual){
      manual=document.createElement('textarea');
      manual.rows=url&&text?4:2;manual.readOnly=true;manual.value=value;
      manual.setAttribute('aria-label',copyLabel+' manually');
      group.append(manual);
    }
    status.textContent='Select and copy the text below.';
    manual.focus();manual.select();
  }
  function action(label,run){
    const button=document.createElement('button');
    button.type='button';button.className='secondary';button.textContent=label;
    button.onclick=async()=>{
      status.textContent='';
      button.disabled=true;
      try{await run();}
      catch(error){if(error?.name!=='AbortError')selectValue();}
      finally{button.disabled=false;}
    };
    group.append(button);
  }
  if(shareLabel&&typeof navigator.share==='function'){
    action(shareLabel,()=>navigator.share(text?{text,url}:{url}));
  }
  action(copyLabel,async()=>{
    await navigator.clipboard.writeText(value);
    manual?.remove();manual=null;
    status.textContent=copied;
  });
  group.append(status);
  return group;
}
