const REPO='/repos/biguci/LaGucci',BRANCH='codex/lagucci-ai-inputs';
const encode=bytes=>{let text='';for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(text);};
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
async function uploadBlob(client,bytes){
  const header=new TextEncoder().encode('blob '+bytes.length+'\0'),gitBytes=new Uint8Array(header.length+bytes.length);gitBytes.set(header);gitBytes.set(bytes,header.length);
  const expected=hex(new Uint8Array(await crypto.subtle.digest('SHA-1',gitBytes)));
  const blob=await client.request(REPO+'/git/blobs',{method:'POST',body:{content:encode(bytes),encoding:'base64'}});
  if(blob.sha!==expected)throw Error('Hash ảnh tham chiếu tải lên không khớp. Chưa gửi yêu cầu AI.');return blob.sha;
}
export async function stageReferences(client,id,references){
  if(!/^[0-9a-f-]{36}$/.test(id)||references.length<1||references.length>6)throw Error('Danh sách ảnh tham chiếu chưa hợp lệ.');
  const manifest={request_id:id,references:[]},entries=[];
  for(const [index,ref]of references.entries()){
    if(!(ref.blob instanceof Blob)||ref.blob.type!=='image/webp'||ref.blob.size<1||ref.blob.size>1024*1024||typeof ref.label!=='string'||!ref.label.trim()||ref.label.length>300)throw Error('Ảnh tham chiếu cần là WebP dưới 1 MB và có tên skin.');
    const bytes=new Uint8Array(await ref.blob.arrayBuffer()),sha=await uploadBlob(client,bytes),sha256=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)));
    const path=`ai-inputs/${id}/reference-${index+1}.webp`;entries.push({path,mode:'100644',type:'blob',sha});
    manifest.references.push({label:ref.label,sha,sha256,bytes:bytes.length,mime:'image/webp'});
  }
  const manifestBytes=new TextEncoder().encode(JSON.stringify(manifest)),manifestSHA=await uploadBlob(client,manifestBytes);
  entries.push({path:`ai-inputs/${id}/references.json`,mode:'100644',type:'blob',sha:manifestSHA});
  for(let attempt=0;attempt<3;attempt++){
    let ref;
    try{ref=await client.request(REPO+'/git/ref/heads/'+BRANCH);}catch(error){if(error.status!==404)throw error;
      const source=await client.request(REPO+'/git/ref/heads/main');
      try{await client.request(REPO+'/git/refs',{method:'POST',body:{ref:'refs/heads/'+BRANCH,sha:source.object.sha}});}catch(error){if(![409,422].includes(error.status))throw error;}
      ref=await client.request(REPO+'/git/ref/heads/'+BRANCH);
    }
    const head=ref.object.sha,base=await client.request(REPO+'/git/commits/'+head);
    const tree=await client.request(REPO+'/git/trees',{method:'POST',body:{base_tree:base.tree.sha,tree:entries}});
    const commit=await client.request(REPO+'/git/commits',{method:'POST',body:{message:'Stage LaGucci skin references '+id,tree:tree.sha,parents:[head]}});
    try{await client.request(REPO+'/git/refs/heads/'+BRANCH,{method:'PATCH',body:{sha:commit.sha,force:false}});return commit.sha;}
    catch(error){if(attempt===2||![409,422].includes(error.status))throw error;}
  }
}
