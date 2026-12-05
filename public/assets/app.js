import {$,node,fold,safeURL,bytes,dateLabel,loadData,cover,toast,snow} from './core.js';
let data=null,quality='all',query='',sort='featured',lastTrigger=null;
const dialog=$('packDialog');
function link(text,url,cls){const el=node('a',cls,text);el.href=safeURL(url)||'#';return el;}
function render(){
  if(!data)return;
  const all=data.packs.filter(p=>p.published!==false),list=all.filter(p=>(quality==='all'||p.quality===quality)&&fold([p.title,p.description,p.subtitle,p.version,p.gameVersion,...(p.tags||[]),...(p.skins||[]).map(s=>`${s.hero_name||''} ${s.skin_name||''} ${s.hero_id} ${s.config_id}`)].join(' ')).includes(fold(query)));
  list.sort((a,b)=>sort==='name'?a.title.localeCompare(b.title,'vi'):sort==='skins'?(b.skinCount-a.skinCount):sort==='newest'?String(b.date).localeCompare(a.date):Number(Boolean(b.featured))-Number(Boolean(a.featured))||String(b.date).localeCompare(a.date));
  const grid=$('packGrid');grid.replaceChildren();grid.setAttribute('aria-busy','false');
  $('packCount').textContent=`${list.length} / ${all.length} pack`;$('emptyState').hidden=list.length>0;
  for(const pack of list){
    const card=node('article','pack-card');card.append(cover(pack));const body=node('div','card-body'),meta=node('div','card-meta');
    meta.append(node('span',pack.featured?'featured-label':'',pack.featured?'✦ LAGUCCI PICK':'AOV COLLECTION'),node('span','',dateLabel(pack.date)));
    const title=node('h3','',pack.title),description=node('p','card-description',pack.subtitle||pack.description),tags=node('div','card-tags');
    for(const tag of pack.tags||[])tags.append(node('span','tag',tag));
    const footer=node('div','card-footer'),info=node('p');info.append(node('strong','',`${pack.skinCount} skin`),document.createTextNode(` · ${pack.version}`));
    const button=node('button','gold-button','Xem & tải pack');button.type='button';button.dataset.packId=pack.id;button.setAttribute('aria-label','Xem và tải '+pack.title);button.onclick=()=>{lastTrigger=button;openPack(pack);};
    footer.append(info,button);body.append(meta,title,description,tags,footer);card.append(body);grid.append(card);
  }
}
function openPack(pack){
  const content=$('dialogContent');content.replaceChildren();const title=node('h2','dialog-title',pack.title);title.id='dialogTitle';
  const chips=node('div','detail-chips');for(const text of [`${pack.skinCount} skin`,pack.quality==='high'?'Máy mạnh':'Máy yếu',`AOV ${pack.gameVersion}`,`Camera +${pack.camera}%`])chips.append(node('span','',text));
  content.append(cover(pack),title,node('p','dialog-subtitle',pack.description),chips);
  const downloads=node('div','download-options');
  for(const file of pack.files){
    if(!safeURL(file.url))continue;const option=node('div','download-option');option.append(node('h3','',file.format==='3105'?'.3105':'ZIP'),node('p','',`${bytes(file.bytes)} · ${file.format==='3105'?'Nhập vào app 3105':'Dán file thủ công'}`));
    const button=link('Tải '+(file.format==='3105'?'.3105':'ZIP'),file.url,file.format==='3105'?'gold-button':'outline-button');button.download='';option.append(button);
    if(file.sha256){const hash=node('button','hash-button','Sao chép SHA-256');hash.type='button';hash.onclick=async()=>{try{await navigator.clipboard.writeText(file.sha256);toast('Đã sao chép SHA-256.');}catch{const code=node('code','hash-value',file.sha256);hash.replaceWith(code);}};option.append(hash);}
    downloads.append(option);
  }
  content.append(downloads);
  if(pack.backup&&safeURL(pack.backup.url)){const backup=node('div','backup-link'),anchor=link('Tải backup chung',pack.backup.url,'');anchor.download='';backup.append(anchor,node('span','',bytes(pack.backup.bytes)));content.append(backup);}
  const notes=node('ul','pack-notes');for(const note of pack.notes||[])notes.append(node('li','',note));content.append(notes);
  if(pack.skins?.length){const details=node('details','skin-list');details.append(node('summary','',`Danh sách ${pack.skins.length} skin`));const list=node('ul');for(const skin of pack.skins)list.append(node('li','',`${skin.hero_name||'Tướng '+skin.hero_id} · ${skin.skin_name||skin.config_id}`));details.append(list);content.append(details);}
  if(!dialog.open)dialog.showModal();document.body.style.overflow='hidden';
  const url=new URL(location.href);url.searchParams.set('pack',pack.id);history.replaceState(null,'',url);
}
dialog.addEventListener('close',()=>{document.body.style.overflow='';const url=new URL(location.href);url.searchParams.delete('pack');history.replaceState(null,'',url);lastTrigger?.focus();});
$('closeDialog').onclick=()=>dialog.close();dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}});
$('search').addEventListener('input',event=>{query=event.target.value;render();});$('sort').onchange=event=>{sort=event.target.value;render();};
for(const button of document.querySelectorAll('[data-quality]'))button.onclick=()=>{quality=button.dataset.quality;for(const other of document.querySelectorAll('[data-quality]')){const active=other===button;other.classList.toggle('active',active);other.setAttribute('aria-pressed',String(active));}render();};
$('clearFilters').onclick=()=>{query='';$('search').value='';document.querySelector('[data-quality=all]').click();$('search').focus();};
addEventListener('keydown',event=>{if(event.key==='/'&&!dialog.open&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)){event.preventDefault();$('search').focus();}});
async function boot(){
  $('loadError').hidden=true;$('packGrid').setAttribute('aria-busy','true');
  try{data=await loadData();render();const newest=data.packs.filter(p=>p.published!==false).sort((a,b)=>String(b.date).localeCompare(a.date))[0];if(newest)document.querySelector('.new-badge').textContent='BẢN '+newest.version;const telegram=safeURL(data.site.telegram);if(telegram)for(const id of ['headerTelegram','guideTelegram','footerTelegram'])$(id).href=telegram;const selected=data.packs.find(p=>p.id===new URL(location.href).searchParams.get('pack')&&p.published!==false);if(selected)openPack(selected);}
  catch(error){$('packGrid').replaceChildren();$('packGrid').setAttribute('aria-busy','false');$('packCount').textContent='Chưa tải được';$('loadError').hidden=false;$('loadErrorMessage').textContent=error.message;}
}
$('retryLoad').onclick=boot;$('year').textContent=String(new Date().getFullYear());snow();boot();
