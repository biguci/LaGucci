import test from 'node:test';
import assert from 'node:assert/strict';
import {ImageJobs} from '../public/assets/image-jobs.js';
test('Dispatch sends a prompt to GitHub Actions without a provider credential',async()=>{
  const calls=[],service=new ImageJobs({request:async(path,options)=>{calls.push({path,options});return {};}});
  const job=await service.start('Create a LaGucci cover for selected skins.','1K');
  const request=calls[1].options.body;assert.equal(request.ref,'main');assert.equal(request.inputs.request_id,job.id);assert.equal(request.inputs.resolution,'1K');assert.equal(request.inputs.provider,'cloudflare');assert.ok(!JSON.stringify(request).includes('API_KEY'));
});
test('Unknown dispatch completion keeps the same job ID for recovery',async()=>{
  const service=new ImageJobs({request:async(path)=>{if(path.endsWith('/dispatches'))throw Error('Network interrupted');return {};}});
  await assert.rejects(service.start('Create a LaGucci cover from these selected skins.'),error=>Boolean(error.pendingJob?.id));
});
test('Wrong image hash is rejected',async()=>{
  const service=new ImageJobs({request:async()=>({encoding:'base64',content:btoa('wrong image')})});
  await assert.rejects(service.image({status:'succeeded',image:{mime:'image/webp',bytes:11,sha:'a'.repeat(40),sha256:'b'.repeat(64)}}),/Hash/);
});
