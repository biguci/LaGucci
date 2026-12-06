const REPO='/repos/biguci/LaGucci';
export async function publicationState(client,commit){
  const data=await client.request(REPO+'/actions/workflows/pages.yml/runs?head_sha='+encodeURIComponent(commit)+'&per_page=10');
  const run=data.workflow_runs.find(run=>run.head_sha===commit);
  if(!run)return {status:'waiting'};
  return {status:run.status==='completed'?(run.conclusion==='success'?'deployed':'failed'):'running',run};
}
export async function retryPublication(client,run){
  if(!Number.isSafeInteger(run?.id)||run.id<1)throw Error('Chưa có lần triển khai để thử lại.');
  await client.request(REPO+'/actions/runs/'+run.id+'/rerun-failed-jobs',{method:'POST'});
}
