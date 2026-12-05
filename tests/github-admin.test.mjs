import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {GitHubAdmin,CATALOG,referencedFiles} from '../public/assets/github-admin.js';
const token='test_admin_credential_not_for_network';
const sha=content=>{const raw=Buffer.from(content);return createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');};
const initial={schemaVersion:1,site:{name:'LaGucci'},packs:[{id:'old',files:[{url:'downloads/old.zip',format:'zip'}],portraits:[]}]};
function server(options={}){
  const calls=[],blobs=new Map(),trees=new Map(),commits=new Map();let head='head0',counter=0;
  const catalog=JSON.stringify(initial,null,2)+'\n',catalogSha=sha(catalog);blobs.set(catalogSha,Buffer.from(catalog));
  trees.set('tree0',new Map([[CATALOG,catalogSha],['public/downloads/old.zip','original-file']]));commits.set(head,{tree:{sha:'tree0'}});
  const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
  const fetcher=async(url,request)=>{
    const route=new URL(url).pathname.replace('/repos/biguci/LaGucci',''),method=request.method,body=request.body?JSON.parse(request.body):null;
    assert.equal(new URL(url).origin,'https://api.github.com');calls.push({route,method,body});
    if(route==='/user')return json({login:options.wrongUser?'someone-else':'biguci'});
    if(route==='')return json({full_name:'biguci/LaGucci',permissions:{push:true}});
    if(route.startsWith('/git/ref/heads/'))return json({object:{sha:head}});
    if(route.startsWith('/contents/')){const id=trees.get(commits.get(head).tree.sha).get(CATALOG);return json({sha:id,encoding:'base64',content:blobs.get(id).toString('base64')});}
    if(route.startsWith('/git/commits/')&&method==='GET')return json(commits.get(route.split('/').pop()));
    if(route.startsWith('/git/trees/')&&method==='GET')return json({tree:[...trees.get(route.split('/').pop())].map(([path,sha])=>({path,sha,type:'blob'})),truncated:false});
    if(route==='/git/blobs'){
      if(options.readOnly)return json({},403);
      if(options.failUpload&&body.encoding==='base64')return json({},500);
      const raw=Buffer.from(body.content,body.encoding==='base64'?'base64':'utf8'),id=sha(raw);blobs.set(id,raw);
      if(options.catalogRace&&body.encoding==='base64'){const t=trees.get(commits.get(head).tree.sha),changed=JSON.stringify({...initial,changed:true});const changedSha=sha(changed);blobs.set(changedSha,Buffer.from(changed));t.set(CATALOG,changedSha);}
      return json({sha:id},201);
    }
    if(route==='/git/trees'&&method==='POST'){const tree=new Map(trees.get(body.base_tree));for(const entry of body.tree)tree.set(entry.path,entry.sha);const id='tree'+ ++counter;trees.set(id,tree);return json({sha:id},201);}
    if(route==='/git/commits'&&method==='POST'){const id='commit'+ ++counter;commits.set(id,{tree:{sha:body.tree},parents:body.parents});return json({sha:id},201);}
    if(route.startsWith('/git/refs/heads/')&&method==='PATCH'){
      assert.equal(body.force,false);assert.deepEqual(commits.get(body.sha).parents,[head]);head=body.sha;
      if(options.lostRefResponse)throw Error('Network dropped after ref update');
      return json({object:{sha:head}});
    }
    throw Error('Unexpected API route: '+method+' '+route);
  };
  return {fetcher,calls,catalogSha,blobs,trees,commits,get head(){return head;}};
}
const pending=()=>new Map([['public/downloads/new.zip',{file:new Blob(['PK\x03\x04test'])}],['public/downloads/new.3105',{file:new Blob(['3105PATCH\0bplist00test'])}],['public/assets/user/cover.jpg',{file:new Blob(['JPEG test'])}]]);
const nextData=()=>({...structuredClone(initial),packs:[...structuredClone(initial.packs),{id:'new',coverImage:'assets/user/cover.jpg',files:[{url:'downloads/new.zip',format:'zip'},{url:'downloads/new.3105',format:'3105'}]}]});
test('Only biguci with actual Contents write access can sign in',async()=>{
  for(const options of [{wrongUser:true},{readOnly:true}]){
    const s=server(options),client=new GitHubAdmin(token,{fetcher:s.fetcher});await assert.rejects(client.authenticate());assert.equal(s.head,'head0');
    await assert.rejects(client.loadCatalog(),/Phiên đã đóng/);
    if(options.wrongUser)assert.equal(s.calls.length,1);
  }
});
test('Files and catalog become reachable in exactly one non-forced ref update',async()=>{
  const s=server(),client=new GitHubAdmin(token,{fetcher:s.fetcher});const loaded=await client.authenticate();assert.equal(loaded.sha,s.catalogSha);
  const result=await client.publish(nextData(),pending(),loaded.sha);
  assert.equal(result.fileCount,3);assert.equal(s.calls.filter(c=>c.method==='PATCH').length,1);
  const tree=s.trees.get(s.commits.get(s.head).tree.sha);assert.equal(tree.get('public/downloads/old.zip'),'original-file');
  for(const [name,item]of pending())assert.equal(tree.get(name),sha(Buffer.from(await item.file.arrayBuffer())));
  const published=JSON.parse(s.blobs.get(tree.get(CATALOG)).toString());assert.equal(published.publication.id,result.publicationId);
  assert.equal(tree.get(CATALOG),result.sha);
  assert.ok(s.calls.findLastIndex(c=>c.method==='PATCH')>s.calls.findLastIndex(c=>c.route==='/git/blobs'));
  client.logout();await assert.rejects(client.loadCatalog(),/Phiên đã đóng/);
});
test('Upload failure and stale catalog never update the branch',async()=>{
  for(const options of [{failUpload:true},{catalogRace:true},{}]){
    const s=server(options),client=new GitHubAdmin(token,{fetcher:s.fetcher});await client.authenticate();
    await assert.rejects(client.publish(nextData(),pending(),Object.keys(options).length?s.catalogSha:'stale-sha'));
    assert.equal(s.head,'head0');assert.equal(s.calls.filter(c=>c.method==='PATCH').length,0);
  }
});
test('A lost ref response is recovered without a second commit',async()=>{
  const s=server({lostRefResponse:true}),client=new GitHubAdmin(token,{fetcher:s.fetcher});await client.authenticate();
  const result=await client.publish(nextData(),pending(),s.catalogSha);assert.equal(result.commit,s.head);assert.equal(s.calls.filter(c=>c.route==='/git/commits'&&c.method==='POST').length,1);
});
test('Missing files and paths outside upload folders are rejected before publication',async()=>{
  const s=server(),client=new GitHubAdmin(token,{fetcher:s.fetcher});await client.authenticate();
  await assert.rejects(client.publish(nextData(),new Map(),s.catalogSha),/Chưa chọn đủ/);
  const data=nextData();data.packs[1].files[0].url='../.github/workflows/a.yml';assert.throws(()=>referencedFiles(data),/cục bộ/);
  assert.equal(s.head,'head0');
});
