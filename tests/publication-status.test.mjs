import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationState,retryPublication} from '../public/assets/publication-status.js';

test('Deployment status follows the exact upload commit and reports Pages failure',async()=>{
  const client={request:async path=>{assert.match(path,/head_sha=owner-commit/);return {workflow_runs:[{id:8,head_sha:'other-commit',status:'completed',conclusion:'success'},{id:9,head_sha:'owner-commit',status:'completed',conclusion:'failure'}]};}};
  const state=await publicationState(client,'owner-commit');assert.equal(state.status,'failed');assert.equal(state.run.id,9);
});
test('Retry reruns the failed deployment without reuploading mod files',async()=>{
  const calls=[],client={request:async(...args)=>calls.push(args)};
  await retryPublication(client,{id:9});assert.deepEqual(calls,[['/repos/biguci/LaGucci/actions/runs/9/rerun-failed-jobs',{method:'POST'}]]);
  await assert.rejects(retryPublication(client,{id:'../other'}));
});
