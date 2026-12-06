import {$,node,safeURL,bytes,validateData,cover,toast,downloadBlob} from './core.js';
import {makeZip} from './zip.js';
import {GitHubAdmin,referencedFiles} from './github-admin.js';
import {createCoverStudio} from './cover-prompt-ui.js';
import {ImageJobs} from './image-jobs.js';
import {publicationState,retryPublication} from './publication-status.js';
const KEY='lagucci-pack-studio-v1';let data=null,current=-1,dirty=false,pending=new Map(),missingFiles=new Set(),fileMeta={},objectURLs=new Map();
let client=null,baseSha=null,publishing=false,watchId=0,lastPublication=null,failedDeployment=null;
const coverStudio=createCoverStudio({getCurrentPack(){if(current<0||!data)return null;return {...data.packs[current],skinsText:$('skinRows').value,skinCount:Number($('skinCount').value)||1,version:$('version').value,camera:Number($('camera').value),tags:$('tags').value.split(',').map(s=>s.trim())};},chooseImage:()=>$('coverFile').click(),getImageService:()=>client?new ImageJobs(client):null,applyImage:file=>chooseCover(file)});
const fields=['title','packId','subtitle','description','version','gameVersion','quality','skinCount','camera','date','theme','tags','coverImage','zipUrl','f3105Url','notes','skinRows','published','featured'];
function status(message){$('draftStatus').textContent=message;}
function normalizeCatalog(catalog){catalog.packs=catalog.packs.filter(pack=>pack.quality!=='low');for(const pack of catalog.packs)delete pack.backup;return catalog;}
function visibilityNotice(){if(current<0)return;const shown=$('published').checked;$('visibilityNotice').textContent=shown?'Pack này sẽ hiển thị công khai sau khi bấm Đăng lên website.':'Pack này đang ẩn. Bật “Hiển thị trên website” nếu muốn khách thấy và tải file.';$('visibilityNotice').classList.toggle('is-hidden',!shown);}
function persist(){try{localStorage.setItem(KEY,JSON.stringify({data,baseSha,pendingPaths:[...new Set([...missingFiles,...pending.keys()])],saved:new Date().toISOString()}));status('Đã lưu bản nháp trên trình duyệt · chưa đăng lên website.');}catch{status('Không lưu được bản nháp trên trình duyệt. Hãy tải bản sao nội dung để giữ dữ liệu.');}}
function setDirty(){dirty=true;status('Bài đang sửa chưa được lưu. Bấm “Lưu vào bản nháp” trước khi xuất.');}
function list(){
  const target=$('adminList');target.replaceChildren();
  for(const [i,pack]of data.packs.entries()){const b=node('button','admin-list-item'+(i===current?' active':''),pack.title);b.type='button';b.append(node('small','',`${pack.published===false?'Bản nháp':'Hiển thị'} · ${pack.version} · ${pack.quality==='high'?'Máy mạnh':'Máy yếu'}`));b.onclick=()=>{if(!saveCurrent())return;select(i);};target.append(b);}
}
function preview(){
  const p=current>=0?data.packs[current]:{},item={...p,title:$('title').value,skinCount:Number($('skinCount').value),quality:$('quality').value,version:$('version').value,theme:$('theme').value,coverImage:$('coverImage').value};
  const target=$('coverPreview');target.replaceChildren();const pendingURL=objectURLs.get(item.coverImage);
  if(pendingURL){const box=node('div','pack-cover'),img=node('img','custom-cover');img.src=pendingURL;img.alt='Ảnh bìa đã chọn';box.append(img);target.append(box);}else if(item.coverImage&&missingFiles.has('public/'+item.coverImage)&&!pending.has('public/'+item.coverImage)){target.append(node('p','field-note','Chọn lại ảnh bìa chưa đăng để xem trước và tải lên.'));}else target.append(cover(item));
}
function select(i){
  current=i;dirty=false;$('editorError').hidden=true;$('editorEmpty').hidden=i>=0;$('editorForm').hidden=i<0;fileMeta={};list();if(i<0)return;
  const p=data.packs[i];for(const field of fields){const el=$(field);if(el.type==='checkbox')el.checked=Boolean(p[field]);else el.value=p[field]??'';}
  $('published').checked=p.published!==false;$('packId').value=p.id;$('tags').value=(p.tags||[]).join(', ');$('notes').value=(p.notes||[]).join('\n');
  $('skinRows').value=(p.skins||[]).map(s=>`${s.hero_name||'Tướng '+s.hero_id} | ${s.skin_name||''}${s.config_id?' | '+s.config_id:''}`).join('\n');
  for(const [slot,format]of [['zip','zip'],['f3105','3105']]){const f=p.files.find(f=>f.format===format);$(slot+'Url').value=f?.url||'';fileMeta[slot]=f?{...f}:{};$(slot+'Info').textContent=f?.bytes?bytes(f.bytes):'';}
  $('editorTitle').textContent='Chỉnh sửa · '+p.title;visibilityNotice();preview();coverStudio.load(p);
}
function fail(message){$('editorError').textContent=message;$('editorError').hidden=false;toast(message);}
function saveCurrent(){
  if(current<0||!dirty)return true;
  if(!$('editorForm').reportValidity())return false;
  try{
    const id=$('packId').value.trim();if(data.packs.some((p,i)=>i!==current&&p.id===id))throw Error('Mã pack đã tồn tại.');
    const old=data.packs[current],files=[];
    for(const [slot,format]of [['zip','zip'],['f3105','3105']]){const url=$(slot+'Url').value.trim();if(!url)continue;if(!safeURL(url))throw Error('Link '+format+' chưa hợp lệ.');files.push({...fileMeta[slot],format,url,...(fileMeta[slot]?.url!==url?{bytes:null,sha256:null}:{})});}
    if($('published').checked&&!files.length)throw Error('Pack hiển thị cần ít nhất một link ZIP hoặc .3105.');
    const image=$('coverImage').value.trim();if(image&&!safeURL(image))throw Error('Đường dẫn ảnh bìa chưa hợp lệ.');
    const oldSkins=new Map((old.skins||[]).map(s=>[s.config_id?String(s.config_id):s.hero_name+'|'+s.skin_name,s]));
    const skins=$('skinRows').value.split('\n').filter(s=>s.trim()).map(line=>{const [hero,skin,id]=line.split('|').map(s=>s.trim());if(!hero||(!skin&&!id)||(id&&!/^\d+$/.test(id)))throw Error('Danh sách skin cần dạng: Tướng | Tên skin | Skin ID (ID có thể để trống).');return {...oldSkins.get(id||hero+'|'+skin),hero_name:hero,skin_name:skin||id,...(id?{config_id:Number(id)}:{})};});
    const pack={...old,id,title:$('title').value.trim(),subtitle:$('subtitle').value.trim(),description:$('description').value.trim(),version:$('version').value.trim(),gameVersion:$('gameVersion').value.trim(),quality:$('quality').value,skinCount:Number($('skinCount').value),camera:Number($('camera').value),date:$('date').value,theme:$('theme').value,coverImage:image,tags:$('tags').value.split(',').map(s=>s.trim()).filter(Boolean),notes:$('notes').value.split('\n').map(s=>s.trim()).filter(Boolean),featured:$('featured').checked,published:$('published').checked,skins,files,
      backup:null};
    validateData({...data,packs:data.packs.map((p,i)=>i===current?pack:p)});data.packs[current]=pack;dirty=false;$('editorError').hidden=true;$('editorTitle').textContent='Chỉnh sửa · '+pack.title;persist();list();return true;
  }catch(error){fail(error.message);return false;}
}
$('editorForm').onsubmit=event=>{event.preventDefault();if(saveCurrent())toast('Đã lưu vào bản nháp.');};
for(const field of fields)$(field).addEventListener('input',()=>{setDirty();if(field==='published')visibilityNotice();if(['title','skinCount','quality','version','theme','coverImage'].includes(field))preview();});
function uniqueId(base){base=base.slice(0,72);let id=base,i=2;while(data.packs.some(p=>p.id===id))id=base+'-'+i++;return id;}
$('newPack').onclick=()=>{if(!data||!saveCurrent())return;const day=new Date(),date=new Date(day.getTime()-day.getTimezoneOffset()*60000).toISOString().slice(0,10);data.packs.push({id:uniqueId('pack-moi'),title:'Pack mới',subtitle:'',description:'Mô tả bộ skin của bạn.',version:'R17',gameVersion:'1.64.1.14',quality:'high',skinCount:1,camera:75,date,theme:'violet',published:false,featured:false,tags:['AOV','iOS'],notes:[],skins:[],files:[]});persist();select(data.packs.length-1);$('published').checked=true;visibilityNotice();setDirty();$('title').focus();};
$('duplicatePack').onclick=()=>{if(!saveCurrent()||current<0)return;const copy=structuredClone(data.packs[current]);copy.id=uniqueId(copy.id+'-copy');copy.title+=' · Bản sao';copy.published=false;data.packs.push(copy);persist();select(data.packs.length-1);};
$('removePack').onclick=()=>{if(current<0)return;data.packs.splice(current,1);dirty=false;persist();select(data.packs.length?Math.min(current,data.packs.length-1):-1);toast('Đã xóa khỏi bản nháp; website đang đăng chưa thay đổi.');};
function filename(name){return name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').replace(/[^a-zA-Z0-9._-]/g,'_').slice(-160);}
async function chooseBinary(slot,file){
  if(!file||current<0)return;
  const editing=current;
  if(!file.name.toLowerCase().endsWith(slot==='f3105'?'.3105':'.zip'))throw Error('File chưa đúng định dạng.');
  if(file.size>90*1024*1024)throw Error('Mỗi file ZIP / .3105 tối đa 90 MB.');
  if(slot==='f3105'){const head=new Uint8Array(await file.slice(0,18).arrayBuffer());if(new TextDecoder().decode(head)!=='3105PATCH\0bplist00')throw Error('File chưa có cấu trúc .3105 hợp lệ; không dùng ZIP chỉ đổi đuôi.');}
  if(slot!=='f3105'){const head=new Uint8Array(await file.slice(0,4).arrayBuffer());if(head[0]!==80||head[1]!==75)throw Error('File chưa có cấu trúc ZIP.');}
  const raw=await file.arrayBuffer(),digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',raw)),b=>b.toString(16).padStart(2,'0')).join('');
  if(current!==editing)throw Error('Bài đang sửa đã thay đổi. Hãy chọn lại file cho đúng pack.');
  let name=digest.slice(0,12)+'-'+filename(file.name),url='downloads/'+name;
  if(data.packs.some(p=>(p.files||[]).some(f=>f.url===url&&f.sha256&&f.sha256!==digest))||(pending.has('public/'+url)&&pending.get('public/'+url).digest!==digest)){name=digest.slice(0,10)+'-'+name;url='downloads/'+name;}
  pending.set('public/'+url,{file,digest});fileMeta[slot]={url,bytes:file.size,sha256:digest};$(slot+'Url').value=url;$(slot+'Info').textContent=bytes(file.size)+' · Đã chọn trên máy, chưa đăng';setDirty();toast('Đã chọn '+file.name);}
for(const slot of ['zip','f3105'])$(slot+'File').onchange=async event=>{try{await chooseBinary(slot,event.target.files[0]);}catch(error){fail(error.message);}finally{event.target.value='';}};
async function chooseCover(file){if(!file||current<0)return;if(!['image/jpeg','image/png','image/webp','image/gif'].includes(file.type)||file.size>5*1024*1024)throw Error('Chọn ảnh JPG, PNG, WebP hoặc GIF dưới 5 MB.');const name=Date.now()+'-'+filename(file.name),url='assets/user/'+name;pending.set('public/'+url,{file});objectURLs.set(url,URL.createObjectURL(file));$('coverImage').value=url;setDirty();preview();}
$('coverFile').onchange=async event=>{try{await chooseCover(event.target.files[0]);}catch(error){fail(error.message);}finally{event.target.value='';}};
$('importData').onclick=()=>$('jsonFile').click();$('jsonFile').onchange=async event=>{try{const file=event.target.files[0];if(!file)return;if(file.size>2*1024*1024)throw Error('packs.json vượt 2 MB.');const imported=validateData(JSON.parse(await file.text()));data=normalizeCatalog(imported);dirty=false;persist();select(data.packs.length?0:-1);toast('Đã nạp danh sách vào bản nháp.');}catch(error){toast(error.message);}finally{event.target.value='';}};
$('resetDraft').onclick=async()=>{try{if(!client)return;const remote=await client.loadCatalog();data=normalizeCatalog(validateData(remote.data));baseSha=remote.sha;dirty=false;pending.clear();missingFiles.clear();persist();select(data.packs.length?0:-1);toast('Đã lấy lại bản đã đăng trên GitHub.');}catch(error){toast(error.message);}};
$('exportData').onclick=()=>{if(!data||!saveCurrent())return;downloadBlob(new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'}),'packs.json');};
$('exportBundle').onclick=async()=>{if(!data||!saveCurrent())return;const b=$('exportBundle');b.disabled=true;try{
  const entries=[['public/data/packs.json',JSON.stringify(data,null,2)+'\n']],needed=new Set();
  for(const p of data.packs){for(const f of p.files||[])needed.add('public/'+f.url);if(p.backup?.url)needed.add('public/'+p.backup.url);if(p.coverImage)needed.add('public/'+p.coverImage);}
  const lost=[...needed].filter(p=>missingFiles.has(p)&&!pending.has(p));
  if(lost.length)throw Error('Hãy chọn lại các file mới đã mất sau khi đóng trang: '+lost.map(p=>p.split('/').pop()).join(', '));
  for(const [path,item]of pending)if(needed.has(path))entries.push([path,item.file]);
  entries.push(['HUONG-DAN.txt','Giải nén bộ đăng. Tải thư mục public vào repository biguci/LaGucci và commit. File public/data/packs.json thay thế danh sách hiện tại. Chỉ file mới đã chọn trong phiên này được đóng gói; các link/file cũ được giữ nguyên.\n']);
  const blob=await makeZip(entries);downloadBlob(blob,'LaGucci-bo-dang-GitHub.zip');toast('Đã xuất bộ đăng. Website sẽ đổi sau khi bạn cập nhật GitHub.');
}catch(error){toast(error.message);}finally{b.disabled=false;}};
addEventListener('beforeunload',event=>{if(dirty||publishing){event.preventDefault();event.returnValue='';}});
function busy(enabled){
  publishing=enabled;$('adminWorkspace').classList.toggle('publishing',enabled);
  for(const control of document.querySelectorAll('#adminWorkspace button,#adminWorkspace input,#adminWorkspace select,#adminWorkspace textarea')){
    if(enabled){control.dataset.prePublishDisabled=String(control.disabled);control.disabled=true;}
    else{control.disabled=control.dataset.prePublishDisabled==='true';delete control.dataset.prePublishDisabled;}
  }
}
async function watchPublication(result){
  lastPublication=result;const id=++watchId;let deployed=false;
  for(let attempt=0;attempt<40;attempt++){
    if(id!==watchId||!client)return;
    try{const response=await fetch('data/packs.json?v='+result.commit+'&t='+Date.now(),{cache:'no-store'});if(response.ok&&(await response.json()).publication?.id===result.publicationId){if(id!==watchId)return;$('publishStatus').textContent='Website đã cập nhật. Ảnh bìa và link tải mới đã sẵn sàng.';$('publishStatus').classList.add('publish-result');$('retryDeployment').hidden=true;toast('Website đã cập nhật thành công.');return;}}catch{}
    if(attempt%2===0){
      try{const state=await publicationState(client,result.commit);if(id!==watchId)return;
        if(state.run){$('publishedCommit').href=state.run.html_url;$('publishedCommit').hidden=false;}
        if(state.status==='failed'){failedDeployment=state.run;$('retryDeployment').hidden=false;$('publishStatus').textContent='File đã lên GitHub nhưng GitHub Pages triển khai thất bại. Bấm Thử triển khai lại; không cần tải lại file.';return;}
        if(state.status==='deployed')deployed=true;
        $('publishStatus').textContent=deployed?'Pages đã triển khai; đang chờ trang tải cập nhật…':'File đã lên GitHub. GitHub Pages đang triển khai website…';
      }catch{/* The public manifest can still confirm deployment with a Contents-only token. */}
    }
    await new Promise(resolve=>setTimeout(resolve,6000));
  }
  if(id===watchId)$('publishStatus').textContent='File đã lên GitHub. Website chưa xác nhận cập nhật; mở Tiến trình cập nhật để theo dõi.';
}
$('retryDeployment').onclick=async()=>{if(!client||!failedDeployment||!lastPublication)return;const button=$('retryDeployment');button.disabled=true;try{await retryPublication(client,failedDeployment);button.hidden=true;$('publishStatus').textContent='Đã yêu cầu GitHub Pages triển khai lại. Không tải lại file.';await new Promise(resolve=>setTimeout(resolve,6000));watchPublication(lastPublication);}catch(error){$('publishStatus').textContent=error.message;}finally{button.disabled=false;}};
$('adminLoginForm').onsubmit=async event=>{
  event.preventDefault();const button=$('adminLoginButton'),secret=$('adminToken').value.trim();$('adminToken').value='';button.disabled=true;button.textContent='Đang xác thực…';$('loginError').hidden=true;
  let candidate;
  try{
    candidate=new GitHubAdmin(secret);const result=await candidate.authenticate();data=normalizeCatalog(validateData(result.data));baseSha=result.sha;client=candidate;
    let restored=false,stale=false;
    try{const draft=JSON.parse(localStorage.getItem(KEY));if(draft?.data&&draft.baseSha===baseSha){data=normalizeCatalog(validateData(draft.data));missingFiles=new Set((draft.pendingPaths||[]).filter(p=>typeof p==='string'));restored=true;}else if(draft?.data)stale=true;}catch{}
    $('loginGate').hidden=true;$('adminWorkspace').hidden=false;$('adminIdentity').textContent=result.user.login;select(data.packs.length?0:-1);
    if(result.data.publication?.id){$('publishStatus').textContent='Đang kiểm tra lần đăng gần nhất…';watchPublication({commit:result.head,publicationId:result.data.publication.id});}
    status(restored?'Đã khôi phục bản nháp. Chọn lại file mới nếu đã đóng phiên trước.':stale?'Đã tải danh sách mới nhất. Bản nháp cũ chưa được áp dụng vì khác phiên bản trên GitHub.':'Đã đăng nhập. Chọn file và bấm Đăng lên website khi sẵn sàng.');
  }catch(error){candidate?.logout();client=null;$('loginError').textContent=error.message;$('loginError').hidden=false;}
  finally{button.disabled=false;button.textContent='Đăng nhập';}
};
$('adminLogout').onclick=()=>{
  if(publishing)return;if(data)persist();client?.logout();client=null;baseSha=null;data=null;current=-1;dirty=false;pending.clear();missingFiles.clear();watchId++;lastPublication=null;failedDeployment=null;$('retryDeployment').hidden=true;
  for(const url of objectURLs.values())URL.revokeObjectURL(url);objectURLs.clear();coverStudio.reset();$('adminWorkspace').hidden=true;$('loginGate').hidden=false;$('adminToken').value='';$('loginError').hidden=true;$('adminToken').focus();toast('Đã đăng xuất quản trị.');
};
$('publishDirect').onclick=async()=>{
  if(publishing||!client||!data||!saveCurrent())return;
  let needed;try{needed=referencedFiles(data);}catch(error){toast(error.message);return;}
  const lost=[...needed].filter(p=>missingFiles.has(p)&&!pending.has(p));
  if(lost.length){toast('Hãy chọn lại file chưa đăng: '+lost.map(p=>p.split('/').pop()).join(', '));return;}
  busy(true);watchId++;failedDeployment=null;$('retryDeployment').hidden=true;$('publishProgress').hidden=false;$('publishProgress').value=0;$('publishedCommit').hidden=true;$('publishStatus').classList.remove('publish-result');$('publishStatus').textContent='Đang kiểm tra phiên bản danh sách trên GitHub…';
  try{
    const result=await client.publish(validateData(data),pending,baseSha,step=>{
      $('publishProgress').value=step.phase==='commit'?90:Math.round(10+step.completed/Math.max(step.total,1)*75);
      $('publishStatus').textContent=step.phase==='commit'?'Đang đăng bài và liên kết file…':`${step.phase==='uploaded'?'Đã tải':'Đang tải'} ${step.name} · ${step.completed}/${step.total} file`;
    });
    data=result.data;baseSha=result.sha;pending.clear();missingFiles.clear();dirty=false;persist();status('Đã đăng bản cập nhật lên GitHub. Website đang được triển khai.');
    for(const slot of ['zip','f3105'])if($(slot+'Url').value)$(slot+'Info').textContent=(fileMeta[slot]?.bytes?bytes(fileMeta[slot].bytes)+' · ':'')+'Đã đăng lên GitHub';
    $('publishProgress').value=100;$('publishStatus').textContent='Đã đăng lên GitHub. Website đang được cập nhật…';$('publishedCommit').href=result.url;$('publishedCommit').hidden=false;toast('Đã đăng thành công. GitHub Pages đang cập nhật website.');watchPublication(result);
  }catch(error){$('publishStatus').textContent='Chưa đăng được: '+error.message;toast(error.message);}
  finally{busy(false);}
};
