import {$,node,toast,downloadBlob} from './core.js';
import {parseSkins,randomSelection,buildCoverPrompt,buildCloudflarePrompt,LAYOUTS} from './cover-prompt.js';
import {createImageGeneration} from './image-generation-ui.js';
import {createReferenceStudio} from './image-references.js';
const STORAGE='lagucci-cover-prompts-v1';
export function createCoverStudio({getCurrentPack,chooseImage,getImageService,applyImage}){
  let rows=[],selected=[],key='',timer=0;
  const referenceStudio=createReferenceStudio({getSelected:()=>selected.map(id=>rows.find(row=>row.key===id)).filter(Boolean)});
  const imageStudio=createImageGeneration({getService:getImageService,getPrompt:()=>$('aiPromptOutput').value,getReferences:()=>referenceStudio.get(),applyImage});
  const controls=['aiSkinList','aiLayout','aiCount','aiHeadline','aiVersion','aiGame','aiBadges','aiGrid','aiCountAuto','aiUseReferences'];
  function config(){return Object.fromEntries(controls.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]).concat([['selected',selected]]));}
  function flush(){if(!key)return;try{const stored=JSON.parse(localStorage.getItem(STORAGE)||'{}');stored[key]=config();localStorage.setItem(STORAGE,JSON.stringify(stored));}catch{}}
  function persist(){clearTimeout(timer);timer=setTimeout(flush,250);}
  function refresh(){
    const max=$('aiLayout').value==='portrait'?1:6;
    selected=selected.filter(id=>rows.some(row=>row.key===id)).slice(0,max);
    if($('aiCountAuto').checked)$('aiCount').value=String(rows.length||Number(getCurrentPack()?.skinCount)||1);
    $('aiCount').readOnly=$('aiCountAuto').checked;
    const picker=$('aiSkinPicker');picker.replaceChildren();
    for(const row of rows){const label=node('label','ai-skin-option'),box=node('input');box.type=max===1?'radio':'checkbox';box.name='aiFeatured';box.checked=selected.includes(row.key);box.value=row.key;
      box.onchange=()=>{if(max===1)selected=[row.key];else if(box.checked){if(selected.length>=max){box.checked=false;toast('Chọn tối đa 6 skin nổi bật.');return;}selected.push(row.key);}else selected=selected.filter(id=>id!==row.key);refresh();persist();};
      label.append(box,node('span','',row.label+(row.id?' · '+row.id:'')));if(selected[0]===row.key)label.append(node('small','ai-primary','Chủ lực'));picker.append(label);
    }
    $('aiSelectionSummary').textContent=`${rows.length} skin trong danh sách · ${selected.length} skin nổi bật đã chọn`;
    referenceStudio.render();
    try{
      const builder=$('aiProvider').value==='cloudflare'?buildCloudflarePrompt:buildCoverPrompt;
      $('aiPromptOutput').value=builder({rows,selected,layout:$('aiLayout').value,count:$('aiCount').value,headline:$('aiHeadline').value,version:$('aiVersion').value,game:$('aiGame').value,badges:$('aiBadges').value,grid:$('aiGrid').checked});
      $('aiPromptStatus').textContent='Mô tả đã sẵn sàng cho nút Tạo ảnh AI.';$('copyCoverPrompt').disabled=false;$('downloadCoverPrompt').disabled=false;
    }catch(error){$('aiPromptOutput').value='';$('aiPromptStatus').textContent=rows.length?error.message:'Dán danh sách skin hoặc lấy danh sách từ bài đang sửa.';$('copyCoverPrompt').disabled=true;$('downloadCoverPrompt').disabled=true;}
  }
  function parse(keep=true){rows=parseSkins($('aiSkinList').value);selected=keep?selected.filter(id=>rows.some(row=>row.key===id)):[];if(!selected.length)selected=rows.slice(0,$('aiLayout').value==='portrait'?1:3).map(row=>row.key);refresh();}
  function fill(pack){
    $('aiSkinList').value=pack?.skinsText||'';$('aiCountAuto').checked=true;$('aiCount').value=String(pack?.skinCount||1);$('aiHeadline').value='MOD PACK';$('aiVersion').value=pack?.version||'';
    $('aiGame').value=(pack?.tags||[]).some(tag=>String(tag).includes('HOK'))?'AOV + HOK':'AOV';
    $('aiBadges').value=['iOS',...(pack?.camera!=null?[`Cam +${pack.camera}%`]:[]),...((pack?.tags||[]).some(tag=>/joy|kill/i.test(tag))?['Joy / Kill']:[])].join(', ');
    parse(false);
  }
  for(const id of controls.filter(id=>id!=='aiCount'))$(id).addEventListener('input',()=>{if(id==='aiSkinList')parse();else refresh();persist();});
  $('aiCount').addEventListener('input',()=>{$('aiCountAuto').checked=false;refresh();persist();});
  $('aiProvider').addEventListener('change',refresh);
  $('loadPackSkins').onclick=()=>{fill(getCurrentPack());persist();};
  $('randomCoverSkins').onclick=()=>{selected=randomSelection(rows,$('aiLayout').value==='portrait'?1:Number($('aiPickCount').value));refresh();persist();};
  $('clearCoverSkins').onclick=()=>{selected=[];refresh();persist();};
  $('copyCoverPrompt').onclick=async()=>{const text=$('aiPromptOutput').value;if(!text)return;try{await navigator.clipboard.writeText(text);toast('Đã sao chép prompt ảnh bìa.');}catch{$('aiPromptOutput').focus();$('aiPromptOutput').select();toast('Hãy sao chép phần prompt đã được chọn.');}};
  $('downloadCoverPrompt').onclick=()=>{if($('aiPromptOutput').value)downloadBlob(new Blob([$('aiPromptOutput').value],{type:'text/plain;charset=utf-8'}),'LaGucci-prompt-anh-bia.txt');};
  $('chooseAICover').onclick=chooseImage;
  return {load(pack){clearTimeout(timer);flush();key=pack?.id||'';referenceStudio.load(key);$('aiUseReferences').checked=true;$('aiLayout').value='mosaic';$('aiGrid').checked=true;fill(getCurrentPack());try{const saved=JSON.parse(localStorage.getItem(STORAGE)||'{}')[key];if(saved){for(const id of controls)if(id in saved){if($(id).type==='checkbox')$(id).checked=Boolean(saved[id]);else $(id).value=saved[id];}if(!LAYOUTS[$('aiLayout').value])$('aiLayout').value='mosaic';rows=parseSkins($('aiSkinList').value);selected=Array.isArray(saved.selected)?saved.selected:[];refresh();}}catch{}imageStudio.load(key);},reset(){clearTimeout(timer);flush();key='';rows=[];selected=[];referenceStudio.reset();imageStudio.reset();}};
}
