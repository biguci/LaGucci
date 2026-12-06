import {stageReferences} from './reference-upload.js';
const REPO='/repos/biguci/LaGucci',WORKFLOW='generate-cover.yml',RESULTS='codex/lagucci-ai-results';
export class ImageJobs{
  constructor(client){this.client=client;}
  async start(prompt,resolution='1K',operation='generate',provider='cloudflare',references=[]){
    if(!['generate','check'].includes(operation)||!['1K','2K'].includes(resolution)||!['cloudflare','gemini'].includes(provider))throw Error('Thiết lập ảnh chưa hợp lệ.');
    if(operation==='generate'&&(new TextEncoder().encode(prompt).length>48000||prompt.length<20))throw Error('Prompt quá ngắn hoặc vượt 48.000 byte. Hãy rút gọn danh sách tham chiếu.');
    await this.client.request(REPO+'/actions/workflows/'+WORKFLOW);
    if(!Array.isArray(references)||references.length>(provider==='cloudflare'?4:6))throw Error('Dịch vụ này không hỗ trợ số ảnh tham chiếu đã chọn.');
    const id=crypto.randomUUID();
    const referenceCommit=operation==='generate'&&references.length?await stageReferences(this.client,id,references):'';
    const job={id,operation,resolution,provider,referenceCount:references.length,createdAt:new Date().toISOString()};
    try{await this.client.request(REPO+'/actions/workflows/'+WORKFLOW+'/dispatches',{method:'POST',body:{ref:'main',inputs:{request_id:id,prompt:operation==='check'?'':prompt,resolution,operation,provider,reference_commit:referenceCommit}}});}
    catch(error){if(!error.status||error.status>=500)error.pendingJob=job;throw error;}
    return job;
  }
  async inspect(job){
    if(!/^[0-9a-f-]{36}$/.test(job.id))throw Error('Mã yêu cầu chưa hợp lệ.');
    let result=null;
    try{const file=await this.client.request(REPO+'/contents/ai-results/'+job.id+'/result.json?ref='+encodeURIComponent(RESULTS));const text=new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0)));result=JSON.parse(text);if(result.request_id!==job.id)throw Error('Kết quả không khớp yêu cầu.');}catch(error){if(error.status!==404)throw error;}
    if(result&&['succeeded','ready','failed'].includes(result.status))return {result,terminal:true};
    const runs=await this.client.request(REPO+'/actions/workflows/'+WORKFLOW+'/runs?event=workflow_dispatch&per_page=30');
    const run=runs.workflow_runs.find(run=>run.display_title?.includes(job.id));
    if(run?.status==='completed')return {terminal:true,result:{status:'failed',error:{code:'job_failed',message:'Lần tạo ảnh chưa hoàn tất. Mở tiến trình GitHub để xem kết quả hoặc artifact; không tự tạo lại.'}},run};
    return {result,run,terminal:false};
  }
  async image(result){
    const info=result.image;
    if(result.status!=='succeeded'||!info||info.mime!=='image/webp'||!Number.isInteger(info.bytes)||info.bytes<1||info.bytes>5*1024*1024||!/^[a-f0-9]{40}$/.test(info.sha)||!/^[a-f0-9]{64}$/.test(info.sha256))throw Error('Kết quả ảnh chưa hợp lệ.');
    const file=await this.client.request(REPO+'/git/blobs/'+info.sha);
    if(file.encoding!=='base64')throw Error('Không đọc được dữ liệu ảnh.');
    const bytes=Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
    const digest=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
    if(bytes.length!==info.bytes||digest!==info.sha256)throw Error('Hash ảnh tải về không khớp.');
    return new Blob([bytes],{type:info.mime});
  }
}
