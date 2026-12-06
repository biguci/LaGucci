// GitHub enforces authentication and repository write access. No embedded secret.
export const OWNER='biguci',REPOSITORY='LaGucci',BRANCH='main';
export const CATALOG='public/data/packs.json';
const API='https://api.github.com';
const encoder=new TextEncoder();
export class GitHubError extends Error{constructor(message,status){super(message);this.status=status;}}
export function validUploadPath(path){
  return typeof path==='string'&&/^(public\/downloads\/|public\/assets\/user\/)[A-Za-z0-9._-]+$/.test(path)&&!path.split('/').some(p=>p==='.'||p==='..');
}
function localPath(url){
  if(/^https?:\/\//i.test(url))return null;
  let value;try{value=decodeURIComponent(url.split(/[?#]/)[0]);}catch{throw Error('Đường dẫn file chưa hợp lệ.');}
  if(!/^(downloads|assets)\//.test(value)||value.includes('\\')||value.split('/').some(p=>!p||p==='.'||p==='..'))throw Error('File cục bộ phải nằm trong downloads/ hoặc assets/.');
  return 'public/'+value;
}
export function referencedFiles(data){
  const paths=new Set();for(const p of data.packs){
    for(const f of [...p.files,...(p.backup?[p.backup]:[])]){const path=localPath(f.url);if(path)paths.add(path);}
    for(const url of p.coverImage?[p.coverImage]:(p.portraits||[])){const path=localPath(url);if(path)paths.add(path);}
  }return paths;
}
function base64(bytes){let value='';for(let i=0;i<bytes.length;i+=32768)value+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(value);}
async function blobSHA(raw){const head=encoder.encode(`blob ${raw.length}\0`),combined=new Uint8Array(head.length+raw.length);combined.set(head);combined.set(raw,head.length);return [...new Uint8Array(await crypto.subtle.digest('SHA-1',combined))].map(b=>b.toString(16).padStart(2,'0')).join('');}
export class GitHubAdmin{
  #token;#fetch;#repo;#branch;
  constructor(token,{fetcher=fetch,branch=BRANCH}={}){
    if(typeof token!=='string'||token.trim().length<20||token.length>1000||/[\x00-\x20]/.test(token.trim()))throw Error('Nhập token quản trị GitHub hợp lệ.');
    this.#token=token.trim();this.#fetch=fetcher.bind(globalThis);this.#repo=`/repos/${OWNER}/${REPOSITORY}`;this.#branch=branch;
  }
  logout(){this.#token='';}
  async request(path,{method='GET',body}={}){
    if(!this.#token)throw new GitHubError('Phiên đã đóng. Hãy đăng nhập lại.',401);
    const response=await this.#fetch(API+path,{method,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+this.#token,'X-GitHub-Api-Version':'2026-03-10',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(300000),redirect:'error'});
    if(!response.ok){
      if(response.status===401)throw new GitHubError('Token không hợp lệ hoặc đã hết hạn. Hãy đăng nhập lại.',401);
      if(response.status===403)throw new GitHubError(response.headers.get('x-ratelimit-remaining')==='0'?'GitHub đang giới hạn lượt gọi. Hãy thử lại sau.':path.includes('/actions/')?'Tác vụ này cần quyền Actions: Read and write trong token GitHub.':'Token chưa có quyền ghi Contents vào repository LaGucci.',403);
      if(response.status===404)throw new GitHubError('Token chưa được cấp quyền truy cập repository biguci/LaGucci.',404);
      if([409,422].includes(response.status))throw new GitHubError('Repository đã thay đổi hoặc GitHub từ chối bản cập nhật. Tải lại danh sách đã đăng trước khi thử tiếp.',response.status);
      throw new GitHubError('GitHub chưa xử lý được yêu cầu (HTTP '+response.status+').',response.status);
    }
    return response.status===204?null:response.json();
  }
  async authenticate(){
    try{
      const user=await this.request('/user');
      if(user.login?.toLowerCase()!==OWNER)throw new GitHubError('Chỉ tài khoản biguci được đăng nhập quản trị trang này.',403);
      const repo=await this.request(this.#repo);
      if(repo.full_name?.toLowerCase()!==`${OWNER}/${REPOSITORY}`.toLowerCase()||repo.permissions?.push===false)throw new GitHubError('Tài khoản chưa có quyền đăng vào LaGucci.',403);
      // An unreferenced empty blob checks the token's real Contents:write scope;
      // the repository branch and public website are not changed by this probe.
      await this.request(this.#repo+'/git/blobs',{method:'POST',body:{content:'',encoding:'utf-8'}});
      const catalog=await this.loadCatalog();return {user:{login:user.login,avatar_url:user.avatar_url},...catalog};
    }catch(error){this.logout();throw error;}
  }
  async head(){const ref=await this.request(this.#repo+'/git/ref/heads/'+this.#branch);return ref.object.sha;}
  async loadCatalog(){
    const head=await this.head(),entry=await this.request(this.#repo+'/contents/'+CATALOG+'?ref='+encodeURIComponent(head));
    if(entry.encoding!=='base64'||!entry.sha)throw Error('Không đọc được danh sách pack trên GitHub.');
    const binary=atob(entry.content.replace(/\s/g,''));const text=new TextDecoder().decode(Uint8Array.from(binary,c=>c.charCodeAt(0)));
    return {data:JSON.parse(text),sha:entry.sha,head};
  }
  async state(){
    const head=await this.head(),commit=await this.request(this.#repo+'/git/commits/'+head),tree=await this.request(this.#repo+'/git/trees/'+commit.tree.sha+'?recursive=1');
    if(tree.truncated)throw Error('Cây file repository quá lớn để kiểm tra trong một lần đăng.');
    return {head,tree:commit.tree.sha,files:new Map(tree.tree.filter(f=>f.type==='blob').map(f=>[f.path,f.sha]))};
  }
  async publish(data,pending,baseSha,onProgress=()=>{}){
    if(!baseSha)throw Error('Hãy tải danh sách đã đăng trước khi xuất bản.');
    const snapshot=structuredClone(data),needed=referencedFiles(snapshot),files=[...pending].filter(([path])=>needed.has(path));
    if(files.some(([path,item])=>!validUploadPath(path)||!(item.file instanceof Blob)||item.file.size>90*1024*1024))throw Error('File tải lên không hợp lệ hoặc vượt 90 MB.');
    const id=crypto.randomUUID();snapshot.publication={id,at:new Date().toISOString(),by:OWNER};
    let state=await this.state();
    if(state.files.get(CATALOG)!==baseSha)throw new GitHubError('Danh sách trên GitHub đã thay đổi. Bản nháp vẫn được giữ; hãy tải lại danh sách đã đăng trước khi sửa tiếp.',409);
    for(const path of needed)if(!state.files.has(path)&&!files.some(([name])=>name===path))throw Error('Chưa chọn đủ file tải lên: '+path.split('/').pop());
    const entries=[];let completed=0;
    for(const [path,item]of files){
      onProgress({phase:'upload',name:path.split('/').pop(),completed,total:files.length});
      const raw=new Uint8Array(await item.file.arrayBuffer()),expected=await blobSHA(raw);
      if(state.files.has(path)&&state.files.get(path)!==expected)throw Error('Tên file đã tồn tại với nội dung khác. Hãy chọn lại file để tạo tên mới.');
      let sha=expected;
      if(state.files.get(path)!==expected){const blob=await this.request(this.#repo+'/git/blobs',{method:'POST',body:{content:base64(raw),encoding:'base64'}});if(blob.sha!==expected)throw Error('GitHub trả về hash file không khớp. Chưa đăng danh sách.');sha=blob.sha;}
      entries.push({path,mode:'100644',type:'blob',sha});completed++;
      onProgress({phase:'uploaded',name:path.split('/').pop(),completed,total:files.length});
    }
    // Re-read after large uploads: preserve source changes and reject catalog conflicts.
    state=await this.state();
    if(state.files.get(CATALOG)!==baseSha)throw new GitHubError('Có bản cập nhật danh sách mới trong lúc tải file. Bản nháp chưa đăng và vẫn được giữ.',409);
    for(const entry of entries)if(state.files.has(entry.path)&&state.files.get(entry.path)!==entry.sha)throw new GitHubError('Tên file đã được cập nhật trong lúc tải lên. Chưa đăng nội dung để tránh ghi đè.',409);
    const text=JSON.stringify(snapshot,null,2)+'\n',catalogRaw=encoder.encode(text),catalogSha=await blobSHA(catalogRaw);
    const catalog=await this.request(this.#repo+'/git/blobs',{method:'POST',body:{content:text,encoding:'utf-8'}});
    if(catalog.sha!==catalogSha)throw Error('Hash danh sách pack không khớp.');
    entries.push({path:CATALOG,mode:'100644',type:'blob',sha:catalog.sha});
    onProgress({phase:'commit',completed,total:files.length});
    const tree=await this.request(this.#repo+'/git/trees',{method:'POST',body:{base_tree:state.tree,tree:entries}});
    const commit=await this.request(this.#repo+'/git/commits',{method:'POST',body:{message:'Publish mod packs from LaGucci admin',tree:tree.sha,parents:[state.head]}});
    try{await this.request(this.#repo+'/git/refs/heads/'+this.#branch,{method:'PATCH',body:{sha:commit.sha,force:false}});}
    catch(error){
      // A dropped response after a successful ref update must not create a second post.
      try{const actual=await this.loadCatalog();if(actual.data.publication?.id!==id)throw error;}catch{throw error;}
    }
    return {data:snapshot,sha:catalog.sha,commit:commit.sha,url:`https://github.com/${OWNER}/${REPOSITORY}/commit/${commit.sha}`,publicationId:id,fileCount:files.length};
  }
}
