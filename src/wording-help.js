import {customerText} from './customer-text.js';
import {client,requireWrites} from './member.js';
import {unsupportedCharacters} from './print-lettering.js';

export function mountWordingHelp({read,apply}){
  const $=id=>document.getElementById(id);
  const section=$('wording-help'),idea=$('word-idea'),button=$('suggest-words'),status=$('word-status'),results=$('word-suggestions'),accountLink=$('word-account');
  function message(text,error=false){status.textContent=text;status.classList.toggle('error',error);}
  function accountAction(text,path){accountLink.textContent=text;accountLink.href=path;accountLink.hidden=false;}
  idea.addEventListener('input',()=>{$('word-idea-count').textContent=idea.value.length+'/300';});
  let checked=false;
  async function checkAvailability(){
    if(!section.open||checked)return;
    checked=true;
    try{
      const response=await fetch('/api/suggest');
      if(response.ok&&!(await response.json()).available&&!status.textContent)message('AI wording help is temporarily unavailable. You can still use your own words or a design starter.');
    }catch{}
  }
  section.addEventListener('toggle',checkAvailability);
  checkAvailability();
  button.addEventListener('click',async()=>{
    accountLink.hidden=true;
    if(!idea.value.trim()){message('Tell us a little about yourself or your idea first.',true);idea.focus();return;}
    const label=button.textContent;button.disabled=true;button.textContent='Thinking of ideas…';results.setAttribute('aria-busy','true');
    try{
      const value=customerText('idea',idea.value);
      requireWrites();
      const {data}=await client.auth.getSession();
      if(!data.session||data.session.user.is_anonymous){
        accountAction('Sign in for wording help','/signin.html?next=%2F');
        throw new Error('Sign in to get AI suggestions. Your current shirt design stays in this browser.');
      }
      message('Creating three ideas for your shirt…');
      const design=read();
      const response=await fetch('/api/suggest',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify({idea:value,font_key:design.font_key,occasion:design.occasion?.name||''}),signal:AbortSignal.timeout(30000)});
      const result=await response.json();
      if(!response.ok){
        if(response.status===401)accountAction('Sign in again','/signin.html?next=%2F');
        if(response.status===403)accountAction('Complete my profile','/account.html');
        throw new Error(result.error||'We could not suggest wording. Please try again.');
      }
      if(!Array.isArray(result.suggestions)||result.suggestions.length!==3)throw new Error('We could not create three ideas. Please try again.');
      const cards=result.suggestions.map((suggestion,index)=>{
        if(['line1','line2'].some(key=>typeof suggestion?.[key]!=='string'||!suggestion[key].trim()||Array.from(suggestion[key]).length>32))throw new Error('These ideas did not fit. Please try again.');
        const card=document.createElement('article');card.className='word-suggestion';
        const heading=document.createElement('h3');heading.textContent='Idea '+(index+1);
        const words=document.createElement('p');words.append(document.createTextNode(suggestion.line1),document.createElement('br'),document.createTextNode(suggestion.line2));
        const use=document.createElement('button');use.type='button';use.textContent='Use these words';use.setAttribute('aria-label','Use idea '+(index+1));
        use.onclick=()=>{
          const current=read();
          if([suggestion.line1,suggestion.line2].some(line=>unsupportedCharacters(line,current.font_key).length)){message('These words cannot print in your current typeface. Choose another typeface or request new ideas.',true);return;}
          apply({...current,line1:suggestion.line1,line2:suggestion.line2});
          results.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b===use)));
          message('Idea '+(index+1)+' applied. Edit the words if you like, then save your design.');
        };
        use.setAttribute('aria-pressed','false');card.append(heading,words,use);return card;
      });
      results.replaceChildren(...cards);message('Choose an idea to replace your two lines. Nothing changes until you choose.');
    }catch(error){message(error.name==='TimeoutError'||error.name==='AbortError'?'Wording help took too long. Please try again.':error.message||'Wording help is unavailable. Please try again.',true);}
    finally{button.disabled=false;button.textContent=label;results.setAttribute('aria-busy','false');}
  });
}
