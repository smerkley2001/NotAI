import QRCode from 'qrcode';
import {artwork} from './proof.js';
import {modelUrl} from './garment-mockup.js';
import {illustratedBlank} from './garments.js';
import {canonicalOrigin,download,shirtTokenPattern} from './qr.js';

async function image(src){
  const img=new Image();img.src=src;await img.decode();return img;
}

// Local-only composition. Public design cards never contain an account, a
// referral code or an invitation. The private gift card is a separate mode.
export async function drawCard(canvas,{design,portrait,gift,invite,name=''}){
  const height=portrait?1350:1080;
  const recipient=name.trim().slice(0,36);
  const c=canvas.getContext('2d');
  canvas.width=1080;canvas.height=height;
  c.fillStyle='#103534';c.fillRect(0,0,1080,height);
  c.fillStyle='#204a45';c.beginPath();c.arc(990,0,480,0,Math.PI*2);c.fill();
  c.fillStyle='#efb68d';c.fillRect(490,120,100,6);
  c.textAlign='center';
  function line(text,y,size,color='#fffcf3',weight=700){
    c.fillStyle=color;c.font=weight+' '+size+'px system-ui, sans-serif';
    while(c.measureText(text).width>954&&size>16)c.font=weight+' '+(--size)+'px system-ui, sans-serif';
    c.fillText(text,540,y,956);
  }
  line('Not AI, Just I.',86,56);
  line(gift?(recipient?'A shirt for '+recipient:'A shirt just for you'):'A little bit of me.',205,58,'#e4f4cc');
  if(invite){
    if(!shirtTokenPattern.test(invite)||!gift||design)throw new Error('This gift link is unavailable.');
    const qr=await image(await QRCode.toDataURL(canonicalOrigin+'/gift/'+invite,{width:640,margin:4,errorCorrectionLevel:'Q'}));
    const edge=height-504;
    c.imageSmoothingEnabled=false;
    c.drawImage(qr,(1080-edge)/2,246,edge,edge);
    line('Scan to design your gift.',height-168,52);
    line('Choose your words, style and size. I’ll review and pay.',height-100,32,'#e4f4cc',500);
    line('Private invitation  /  Keep this code just for you',height-42,26,'#ffd0ad',500);
  }else{
    const d=design;let photo,model=true;
    try{photo=await image(modelUrl(d.shirt_color,'front'));}
    catch{model=false;photo=await image(illustratedBlank(d.shirt_color,'front',d.preferred_style));}
    const proof=await image('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(artwork(d)));
    const h=height-445,w=h*384/479,x=(1080-w)/2,y=240;
    c.save();c.beginPath();c.roundRect(x,y,w,h,38);c.clip();
    const bleed=model?.025:0;
    c.drawImage(photo,x-w*bleed/2,y-h*bleed*.12,w*(1+bleed),h*(1+bleed));
    const width=w*(model?.44:.39);
    c.drawImage(proof,x+w*(model?.49:.5)-width/2,y+h*(model?.37:.24),width,width*proof.naturalHeight/proof.naturalWidth);
    c.restore();
    line(d.line1,height-139,48);
    line(d.line2,height-82,48);
    line(gift?'A personal design  /  notaijusti.com':'Make yours at notaijusti.com',height-26,27,'#e4f4cc',500);
  }
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Could not create this image.')),'image/png'));
}

export function shareCard({design,gift=false,invite,createLink}){
  const dialog=document.createElement('dialog');dialog.className='fit-dialog share-card';
  dialog.setAttribute('aria-labelledby','share-title');
  dialog.innerHTML=`<button type="button" class="secondary card-close">Close</button>
    <h2 id="share-title"></h2><p class="card-note"></p>
    <label class="card-name">Recipient name (optional)<input maxlength="36" autocomplete="off"></label>
    <label>Image shape<select><option value="square">Square · 1080 × 1080</option><option value="portrait">Portrait · 1080 × 1350</option></select></label>
    <canvas role="img"></canvas>
    <div class="card-actions"><button type="button" class="primary card-download">Download image</button>
    <button type="button" class="secondary card-send">Send to a friend</button></div>
    <p class="card-message" role="status"></p>`;
  dialog.querySelector('h2').textContent=invite?'Private gift invitation':gift?'A gift for them':'Share my design';
  dialog.querySelector('.card-note').textContent=invite?'This image contains the private invitation link. Send it only to your recipient.':gift?'An announcement to send yourself. This does not create an order or invitation.':'Only the shirt and your words appear. Download a social image or ask a friend what they think.';
  const name=dialog.querySelector('input'),shape=dialog.querySelector('select'),canvas=dialog.querySelector('canvas');
  const save=dialog.querySelector('.card-download'),send=dialog.querySelector('.card-send'),message=dialog.querySelector('.card-message');
  canvas.setAttribute('aria-label',invite?'Private invitation QR code':'Shirt preview. '+design.line1+' '+design.line2);
  name.parentElement.hidden=!gift;
  if(!gift)send.textContent='Ask a friend what they think';
  document.body.append(dialog);dialog.showModal();
  dialog.querySelector('.card-close').onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  let version=0,file;
  async function render(){
    const current=++version;
    save.disabled=send.disabled=true;message.textContent='Preparing image…';
    canvas.hidden=true;
    try{
      const buffer=document.createElement('canvas');
      const blob=await drawCard(buffer,{design,invite,gift,name:name.value,portrait:shape.value==='portrait'});
      if(current!==version||!dialog.open)return;
      canvas.width=buffer.width;canvas.height=buffer.height;
      canvas.getContext('2d').drawImage(buffer,0,0);canvas.hidden=false;
      file=new File([blob],'notai-'+(gift?'gift':'design')+'-'+shape.value+'.png',{type:'image/png'});
      save.disabled=false;
      send.hidden=!navigator.share||!navigator.canShare?.({files:[file]});send.disabled=false;
      message.textContent=send.hidden?'Download the image to send it in your favorite app.':'';
    }catch{if(current===version)message.textContent='Image unavailable. Check your connection and try again.';}
  }
  shape.onchange=name.oninput=render;
  save.onclick=()=>download(file,file.name,'image/png');
  send.onclick=async()=>{
    try{await navigator.share({files:[file],text:gift?'Something just for you!':'What do you think of my shirt?'});}
    catch(error){if(error.name!=='AbortError')message.textContent='Download the image and share it from your device.';}
  };
  if(!gift){
    const section=document.createElement('section');
    section.innerHTML=`<h3>Share an editable copy</h3><p>Anyone with this link can view the saved version and customize their own copy. No referral credit is attached. Revoke links in <a href="/shares.html">My shares</a>.</p>
       <button type="button" class="secondary">Create a link to this version</button>
       <input id="share-url" aria-label="Shared design link" readonly hidden>
       <button type="button" class="secondary" hidden>Copy link</button><p role="status"></p>`;
    dialog.append(section);
    const [create,copy]=section.querySelectorAll('button'),out=section.querySelector('input'),status=section.querySelector('[role=status]');
    if(!createLink){create.hidden=true;status.textContent='Save your design to your account first to create a link.';}
    create.onclick=async()=>{
      create.disabled=true;
      try{out.value=await createLink();out.hidden=copy.hidden=false;create.hidden=true;out.select();status.textContent='Link created for this saved version.';}
      catch(e){status.textContent=e.message||'Could not create the link.';create.disabled=false;}
    };
    copy.onclick=async()=>{
      try{await navigator.clipboard.writeText(out.value);status.textContent='Copied.';}
      catch{out.select();status.textContent='Select and copy the link above.';}
    };
  }
  render();
}
