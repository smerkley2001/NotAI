export async function sendTransactionalEmail(message,idempotencyKey,key){
  const response=await fetch('https://api.resend.com/emails',{method:'POST',signal:AbortSignal.timeout(9000),headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify(message)});
  if(!response.ok){const error=new Error('Email service returned '+response.status);error.status=response.status;error.review=[400,401,403,409,422].includes(response.status);throw error;}
  const data=await response.json();if(!data.id)throw new Error('Email receipt unavailable.');return data.id;
}
