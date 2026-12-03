const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});

export function centralDay(now=new Date()){
  return formatter.format(now);
}

export function inRange(from,to,day=centralDay()){
  return (!from||day>=from)&&(!to||day<=to);
}

export function occasionOrderingOpen(occasion,now=new Date()){
  return occasion?.status==='published'&&inRange(occasion.order_from,occasion.order_to,centralDay(now));
}
