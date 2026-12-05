export const $=id=>document.getElementById(id);
export const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
export const fold=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().trim();
export function safeURL(value){
  if(typeof value!=='string'||!value.trim())return null;
  try{const url=new URL(value,document.baseURI);return ['https:','http:'].includes(url.protocol)?url.href:null;}catch{return null;}
}
export function bytes(value){const n=Number(value);if(value==null||!Number.isFinite(n)||n<0)return 'Chưa rõ dung lượng';return n>=1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.ceil(n/1024)} KB`;}
export function dateLabel(value){const date=new Date(value+'T12:00:00');return Number.isNaN(date.valueOf())?'Chưa có ngày':date.toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'});}
export function validateData(data){
  if(data?.schemaVersion!==1||!Array.isArray(data.packs)||!data.site)throw Error('Danh sách pack chưa đúng định dạng.');
  const ids=new Set();
  for(const pack of data.packs){
    if(!pack||typeof pack.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,79}$/.test(pack.id)||ids.has(pack.id))throw Error('Mã pack không hợp lệ hoặc bị trùng.');
    ids.add(pack.id);
    if(typeof pack.title!=='string'||!pack.title.trim()||!['high','low'].includes(pack.quality)||!Array.isArray(pack.files))throw Error('Pack thiếu tên, chất lượng hoặc link tải.');
    if(pack.published!==false&&!pack.files.length)throw Error('Pack hiển thị cần ít nhất một link tải.');
    for(const file of pack.files){if(!['zip','3105'].includes(file.format)||!safeURL(file.url))throw Error('Link tải pack không hợp lệ.');}
  }
  return data;
}
export async function loadData(){const response=await fetch('data/packs.json',{cache:'no-cache'});if(!response.ok)throw Error('Không đọc được data/packs.json. Hãy thử tải lại trang.');return validateData(await response.json());}
export function cover(pack){
  const el=node('div','pack-cover '+(pack.theme==='blue'?'blue':''));
  if(pack.coverImage&&safeURL(pack.coverImage)){const image=node('img','custom-cover');image.src=safeURL(pack.coverImage);image.alt='Ảnh bìa '+pack.title;image.loading='lazy';el.append(image);return el;}
  const portraits=node('div','cover-portraits');portraits.setAttribute('aria-hidden','true');
  for(const src of (pack.portraits||['assets/billow.jpg','assets/nakroth.jpg','assets/airi.jpg']).slice(0,3)){
    const image=node('img');image.src=safeURL(src)||'assets/airi.jpg';image.alt='';image.loading='lazy';image.onerror=()=>{image.onerror=null;image.src='assets/airi.jpg';};portraits.append(image);
  }
  const top=node('div','cover-top');top.append(node('span','cover-brand','LaGucci.'),node('span','cover-badge',`${pack.version||'MOD PACK'} · iOS`));
  const title=node('div','cover-title');title.append(node('span','', 'AOV COLLECTION'),node('strong','',`${pack.skinCount||0} SKIN`));
  el.append(portraits,node('div','cover-shade'),top,title,node('span','cover-quality',pack.quality==='high'?'MÁY MẠNH':'MÁY YẾU'));
  return el;
}
export function toast(message){const target=$('toast');if(!target)return;target.textContent=message;target.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>target.hidden=true,3500);}
export function downloadBlob(blob,name){const url=URL.createObjectURL(blob),link=node('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}
export function snow(){
  const canvas=$('snow'),button=$('motionToggle');if(!canvas||!button)return;
  const context=canvas.getContext('2d');if(!context)return;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');let enabled=!reduced.matches;
  try{const saved=localStorage.getItem('lagucci-snow');if(saved!==null&&!reduced.matches)enabled=saved==='on';}catch{}
  let width=0,height=0,last=0,frame=0;
  const flakes=Array.from({length:44},()=>({x:Math.random(),y:Math.random(),r:.5+Math.random()*1.2,s:4+Math.random()*8,phase:Math.random()*6}));
  function size(){width=innerWidth;height=innerHeight;const dpr=Math.min(devicePixelRatio||1,2);canvas.width=width*dpr;canvas.height=height*dpr;context.setTransform(dpr,0,0,dpr,0,0);}
  function draw(now){frame=0;if(!enabled||document.hidden)return;const dt=last?Math.min((now-last)/1000,.05):0;last=now;context.clearRect(0,0,width,height);for(const flake of flakes){flake.y+=flake.s*dt/height;if(flake.y>1.02)flake.y=-.02;context.beginPath();context.fillStyle=`rgba(216,202,239,${.18+flake.r*.16})`;context.arc(flake.x*width+Math.sin(now/7000+flake.phase)*13,flake.y*height,flake.r,0,Math.PI*2);context.fill();}frame=requestAnimationFrame(draw);}
  function sync(){cancelAnimationFrame(frame);frame=0;last=0;canvas.hidden=!enabled;button.setAttribute('aria-pressed',String(enabled));button.setAttribute('aria-label',enabled?'Tắt hiệu ứng tuyết':'Bật hiệu ứng tuyết');button.title=enabled?'Tắt hiệu ứng tuyết':'Bật hiệu ứng tuyết';if(enabled&&!document.hidden)frame=requestAnimationFrame(draw);}
  button.onclick=()=>{enabled=!enabled;try{localStorage.setItem('lagucci-snow',enabled?'on':'off');}catch{}sync();};
  reduced.addEventListener('change',event=>{if(event.matches){enabled=false;sync();}});document.addEventListener('visibilitychange',sync);addEventListener('resize',size);size();sync();
}
