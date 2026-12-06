import {$,toast,downloadBlob} from './core.js';
const STORAGE='lagucci-image-jobs-v1';
export function createImageGeneration({getService,getPrompt,getReferences,applyImage}){
  let key='',job=null,blob=null,url=null,sequence=0,working=false;
  function remember(packKey=key,packJob=job){if(!packKey||!packJob)return;try{const saved=JSON.parse(localStorage.getItem(STORAGE)||'{}');saved[packKey]=packJob;localStorage.setItem(STORAGE,JSON.stringify(saved));}catch{}}
  function buttons(active){working=active;$('generateAICover').disabled=active;$('checkAISetup').disabled=active;$('resumeAIJob').hidden=active||!job;}
  function clearImage(){blob=null;if(url)URL.revokeObjectURL(url);url=null;$('aiGeneratedResult').hidden=true;$('aiGeneratedImage').removeAttribute('src');}
  async function monitor(){
    if(!job||!key)return;const version=++sequence,service=getService();if(!service)return;buttons(true);
    try{
      for(let attempt=0;attempt<120;attempt++){
        if(version!==sequence)return;
        const state=await service.inspect(job);if(version!==sequence)return;
        if(state.run){$('aiJobLink').href=state.run.html_url;$('aiJobLink').hidden=false;}
        if(state.terminal){
          if(state.result.status==='failed'){job.terminal=true;remember();$('aiJobStatus').textContent=state.result.error?.message||'Chưa tạo được ảnh.';if(state.result.error?.code==='missing_api_key')$(job.provider==='cloudflare'?'cloudflareSetupHelp':'geminiSetupHelp').open=true;return;}
          if(state.result.status==='ready'){job.terminal=true;remember();$('aiJobStatus').textContent='Đã có cấu hình '+(state.result.provider==='cloudflare'?'Cloudflare':'Gemini')+' trong GitHub Secrets. Quyền gọi model và hạn mức được kiểm tra khi tạo ảnh.';return;}
          const resultBlob=await service.image(state.result);if(version!==sequence)return;
          clearImage();blob=resultBlob;url=URL.createObjectURL(blob);$('aiGeneratedImage').src=url;$('aiGeneratedResult').hidden=false;job.terminal=true;remember();$('aiJobStatus').textContent='Ảnh đã tạo xong. Chọn Dùng làm ảnh bìa để đưa vào bài đang sửa.';return;
        }
        $('aiJobStatus').textContent=state.result?.status==='generating'?'AI đang tạo ảnh… Bạn có thể chờ tại đây.':state.run?.status==='queued'?'Yêu cầu đang xếp hàng trên GitHub Actions…':'Đang chuẩn bị backend tạo ảnh…';
        await new Promise(resolve=>setTimeout(resolve,5000));
      }
      $('aiJobStatus').textContent='Chưa nhận được kết quả. Bấm Kiểm tra lại kết quả để tiếp tục theo dõi yêu cầu cũ.';
    }catch(error){$('aiJobStatus').textContent=error.message;}
    finally{if(version===sequence)buttons(false);}
  }
  async function start(operation){
    if(working)return;
    if(job&&!job.terminal){$('aiJobStatus').textContent='Đang có yêu cầu chưa xác nhận kết quả. Hãy kiểm tra lại yêu cầu cũ trước.';return;}
    const service=getService();if(!service){toast('Đăng nhập quản trị trước khi tạo ảnh.');return;}
    const prompt=getPrompt();if(operation==='generate'&&!prompt){toast('Dán danh sách và chọn skin nổi bật trước.');return;}
    let references=[];try{if(operation==='generate')references=getReferences();}catch(error){$('aiJobStatus').textContent=error.message;return;}
    const originKey=key,version=++sequence;
    buttons(true);clearImage();$('aiJobLink').hidden=true;$('aiJobStatus').textContent=references.length?'Đang tải ảnh tham chiếu và gửi yêu cầu AI…':'Đang gửi yêu cầu đến backend…';
    try{const started=await service.start(prompt,$('aiResolution').value,operation,$('aiProvider').value,references);remember(originKey,started);if(version!==sequence)return;job=started;buttons(false);monitor();}
    catch(error){if(error.pendingJob)remember(originKey,error.pendingJob);if(version!==sequence)return;if(error.pendingJob){job=error.pendingJob;$('aiJobStatus').textContent='Chưa xác nhận được việc gửi yêu cầu. Bấm Kiểm tra lại kết quả; không gửi lại tự động.';}else $('aiJobStatus').textContent=error.message;buttons(false);}
  }
  $('generateAICover').onclick=()=>start('generate');$('checkAISetup').onclick=()=>start('check');$('resumeAIJob').onclick=monitor;
  $('useGeneratedCover').onclick=async()=>{if(!blob||!job)return;try{await applyImage(new File([blob],'LaGucci-AI-'+job.id+'.webp',{type:'image/webp'}));toast('Đã dùng ảnh AI làm bìa. Bấm Đăng lên website khi bài sẵn sàng.');}catch(error){toast(error.message);}};
  $('downloadGeneratedCover').onclick=()=>{if(blob&&job)downloadBlob(blob,'LaGucci-AI-'+job.id+'.webp');};
  return {load(next){sequence++;key=next;job=null;clearImage();buttons(false);$('aiJobLink').hidden=true;$('aiJobStatus').textContent='Chọn Cloudflare để dùng hạn mức miễn phí hằng ngày; cần thiết lập hai secret một lần.';try{job=JSON.parse(localStorage.getItem(STORAGE)||'{}')[key]||null;}catch{}if(job)monitor();},reset(){sequence++;key='';job=null;clearImage();buttons(false);}};
}
