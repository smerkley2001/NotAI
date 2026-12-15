// Encode on output. Keep persisted customer text available for plain text and print.
const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
export function escapeHtml(value){
  return String(value??'').replace(/[&<>"']/g,c=>entities[c]);
}

// Inline JSON uses the HTML script data context, where HTML entities would change its contents.
export function scriptData(value){
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
}
