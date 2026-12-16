// Keep private UI bound to the first signed-in account that opened it.
// Detached controls and outstanding renders cannot become part of another account's view.
export function protectView(client,onClear){
  let accountId,cleared=false;
  function observe(session){
    if(cleared)return false;
    const id=session?.user?.is_anonymous?null:session?.user?.id;
    if(!accountId&&id)accountId=id;
    if(!accountId||accountId===id)return true;
    cleared=true;
    const view=document.createElement('main'),heading=document.createElement('h1');
    const note=document.createElement('p'),link=document.createElement('a');
    heading.textContent=id?'Account changed':'You’re signed out';
    note.textContent='This tab was open for a different session. Reopen your account to continue.';
    link.href=id?'/account.html':'/signin.html';
    link.textContent=id?'Open my account':'Sign in';
    link.className='primary';
    view.append(heading,note,link);
    document.title=heading.textContent+' — Not AI, Just I';
    document.body.replaceChildren(view);
    document.body.hidden=false;
    try{history.replaceState(null,'',link.href);}catch{}
    onClear?.();
    heading.tabIndex=-1;
    heading.focus();
    return false;
  }
  async function check(){
    if(cleared)return false;
    try{
      const {data}=await client.auth.getSession();
      return observe(data.session);
    }catch{return observe(null);}
  }
  // Never call another auth method from inside the auth event handler.
  client.auth.onAuthStateChange((event,session)=>observe(event==='SIGNED_OUT'?null:session));
  window.addEventListener('storage',event=>{
    if(event.key===null||event.key.endsWith('-auth-token'))void check();
  });
  window.addEventListener('focus',check);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
  window.addEventListener('pagehide',event=>{if(event.persisted&&accountId&&!cleared)document.body.hidden=true;});
  window.addEventListener('pageshow',async event=>{
    if(event.persisted&&await check())document.body.hidden=false;
  });
  void check();
  return check;
}
