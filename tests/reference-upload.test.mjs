import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ImageJobs} from '../public/assets/image-jobs.js';

function fixture(){
  const calls=[],blobs=new Map();
  const client={request:async(path,options={})=>{calls.push({path,options});
    if(path.endsWith('/git/blobs')){const bytes=Buffer.from(options.body.content,'base64'),sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');blobs.set(sha,bytes);return {sha};}
    if(path.includes('/git/ref/heads/'))return {object:{sha:'a'.repeat(40)}};
    if(path.includes('/git/commits/')&&!options.body)return {tree:{sha:'b'.repeat(40)}};
    if(path.endsWith('/git/trees'))return {sha:'c'.repeat(40)};
    if(path.endsWith('/git/commits'))return {sha:'d'.repeat(40)};
    return {};
  }};return {client,calls,blobs};
}
test('References are staged off main and dispatched by pinned commit with skin labels',async()=>{
  const {client,calls,blobs}=fixture();
  const job=await new ImageJobs(client).start('Create a finished cover using these original characters.','1K','generate','cloudflare',[{label:'Airi — Kiếm Vũ',blob:new Blob(['webp-test'],{type:'image/webp'})}]);
  const dispatch=calls.find(item=>item.path.endsWith('/dispatches')).options.body;
  assert.equal(dispatch.inputs.reference_commit,'d'.repeat(40));assert.equal(dispatch.inputs.request_id,job.id);
  assert.ok(!JSON.stringify(dispatch).includes('webp-test'));
  const manifest=[...blobs.values()].map(bytes=>{try{return JSON.parse(bytes);}catch{return null;}}).find(item=>item?.references);
  assert.equal(manifest.references[0].label,'Airi — Kiếm Vũ');assert.equal(manifest.request_id,job.id);
  assert.equal(calls.filter(item=>item.options.method==='PATCH').length,1);
  assert.match(calls.find(item=>item.options.method==='PATCH').path,/codex\/lagucci-ai-inputs$/);
});
test('Cloudflare rejects more than four references before any image upload or dispatch',async()=>{
  const {client,calls}=fixture();await assert.rejects(new ImageJobs(client).start('Create a finished cover using these original characters.','1K','generate','cloudflare',Array(5).fill({})),/số ảnh/);
  assert.equal(calls.some(item=>item.options.method==='POST'),false);
});
test('Corrupt upload hash never dispatches an image generation',async()=>{
  const calls=[],client={request:async(path)=>{calls.push(path);return {sha:'0'.repeat(40)};}};
  await assert.rejects(new ImageJobs(client).start('Create a finished cover using these original characters.','1K','generate','cloudflare',[{label:'Airi',blob:new Blob(['webp'],{type:'image/webp'})}]),/Hash/);
  assert.equal(calls.some(path=>path.endsWith('/dispatches')),false);
});
