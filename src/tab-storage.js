// Storage is optional. In particular, accessing the property can itself throw.
export function tabRead(key){
  try{return sessionStorage.getItem(key);}catch{return null;}
}
export function tabWrite(key,value){
  try{sessionStorage.setItem(key,value);return true;}catch{return false;}
}
export function tabRemove(key){
  try{sessionStorage.removeItem(key);}catch{}
}
