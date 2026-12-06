import {$,node,toast} from './core.js';

export async function prepareReference(file){
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Chọn ảnh JPG, PNG hoặc WebP tối đa 10 MB.');
  let image;
  try{image=await createImageBitmap(file);}catch{throw Error('Không đọc được ảnh tham chiếu. Hãy chọn lại ảnh JPG, PNG hoặc WebP.');}
  try{
    if(image.width*image.height>40_000_000)throw Error('Ảnh quá lớn. Chọn ảnh dưới 40 megapixel.');
    const scale=Math.min(1,1536/Math.max(image.width,image.height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.9,.8,.65]){
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
      if(blob?.type==='image/webp'&&blob.size<=1024*1024)return blob;
    }
    throw Error('Chưa nén được ảnh dưới 1 MB. Hãy chọn ảnh nhỏ hơn.');
  }finally{image.close();}
}

export function createReferenceStudio({getSelected}){
  let packKey='',active=true,pending=0,epoch=0;const packs=new Map();
  function entries(){if(!packs.has(packKey))packs.set(packKey,new Map());return packs.get(packKey);}
  function render(){
    active=$('aiUseReferences').checked;const rows=getSelected(),files=entries(),target=$('aiReferenceList');target.replaceChildren();target.hidden=!active;
    const limit=$('aiProvider').value==='cloudflare'?4:6,ready=rows.filter(row=>files.has(row.key)).length;
    $('aiReferenceStatus').textContent=active?`${ready}/${rows.length} skin đã có ảnh · ${$('aiProvider').value==='cloudflare'?'Cloudflare: tối đa 4 ảnh':'Gemini: tối đa 6 ảnh'}.`:'Đang tạo bằng tên skin; ảnh gốc sẽ không được gửi.';
    if(!active)return;
    for(const row of rows){
      const card=node('div','ai-reference-card');card.dataset.skinKey=row.key;card.append(node('strong','',row.label));
      const saved=files.get(row.key);
      if(saved){const image=node('img');image.src=saved.url;image.alt='Tham chiếu '+row.label;card.append(image);}
      else card.append(node('div','reference-empty','Chọn ảnh skin gốc'));
      const picker=node('label','file-button',saved?'Đổi ảnh':'Tải ảnh gốc'),input=node('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.hidden=true;input.dataset.referenceKey=row.key;
      input.onchange=async()=>{const file=input.files[0];if(!file)return;const origin=packKey,originalFiles=files,version=epoch;pending++;
        try{const blob=await prepareReference(file);if(version!==epoch)return;const old=originalFiles.get(row.key);if(old)URL.revokeObjectURL(old.url);originalFiles.set(row.key,{blob,url:URL.createObjectURL(blob)});if(origin===packKey)render();}
        catch(error){if(version===epoch)toast(error.message);}finally{if(version===epoch)pending--;input.value='';}};
      picker.append(input);card.append(picker);
      if(saved){const remove=node('button','text-button','Bỏ ảnh');remove.type='button';remove.onclick=()=>{URL.revokeObjectURL(saved.url);files.delete(row.key);render();};card.append(remove);}
      target.append(card);
    }
    if(rows.length>limit)$('aiReferenceStatus').textContent+=' Hãy giảm số skin nổi bật hoặc đổi dịch vụ trước khi tạo.';
  }
  $('aiUseReferences').onchange=render;
  return {
    render,load(key){packKey=key;render();},
    get(){if(!$('aiUseReferences').checked)return [];if(pending)throw Error('Ảnh đang được xử lý. Chờ một chút rồi bấm Tạo ảnh AI.');const rows=getSelected(),files=entries(),limit=$('aiProvider').value==='cloudflare'?4:6;
      if(rows.length>limit)throw Error('Dịch vụ đang chọn chỉ nhận tối đa '+limit+' ảnh tham chiếu. Giảm số skin nổi bật trước khi tạo.');
      const missing=rows.filter(row=>!files.has(row.key));if(missing.length)throw Error('Cần tải ảnh gốc cho: '+missing.map(row=>row.label).join(', '));
      return rows.map(row=>({label:row.label,blob:files.get(row.key).blob}));},
    reset(){epoch++;packKey='';pending=0;for(const files of packs.values())for(const file of files.values())URL.revokeObjectURL(file.url);packs.clear();}
  };
}
