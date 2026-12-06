"""Owner-only image job. Provider credentials stay in Actions."""
import base64
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import time
import urllib.error
import urllib.request
import uuid

REPO='biguci/LaGucci'
RESULT_BRANCH='codex/lagucci-ai-results'
MODEL='gemini-nano-banana-2.1'
CF_MODEL='@cf/leonardo/lucid-origin'
CF_REFERENCE_MODEL='@cf/black-forest-labs/flux-2-klein-4b'
SIZE='16:9'
MAX_IMAGE=5*1024*1024

class JobError(Exception):
    def __init__(self,code,message,diagnostic=None):super().__init__(message);self.code=code;self.diagnostic=diagnostic

def validate_event(event,repository):
    if repository!=REPO or event.get('sender',{}).get('login','').lower()!='biguci':raise JobError('forbidden','Chỉ quản trị biguci được tạo ảnh.')
    data=event.get('inputs',{});request_id=data.get('request_id','')
    try:
        if str(uuid.UUID(request_id))!=request_id:raise ValueError()
    except ValueError:raise JobError('invalid_request','Mã yêu cầu chưa hợp lệ.')
    operation=data.get('operation','generate');resolution=data.get('resolution','1K');prompt=data.get('prompt','')
    if operation not in ('generate','check') or resolution not in ('1K','2K'):raise JobError('invalid_request','Chất lượng hoặc thao tác chưa hợp lệ.')
    if operation=='generate' and(not isinstance(prompt,str)or not 20<=len(prompt.encode('utf8'))<=48000):raise JobError('invalid_prompt','Prompt cần từ 20 đến 48.000 byte UTF-8.')
    return request_id,operation,resolution,prompt

def reference_prompt(prompt,references):
    if not references:return prompt
    labels='; '.join('image '+str(index)+' = '+json.dumps(ref['label'],ensure_ascii=False)for index,ref in enumerate(references))
    return ('Create the cover using ONLY the characters from the supplied reference images. Preserve each character\'s face, hairstyle, costume, skin colors, armor, accessories and weapon. Do not invent substitute characters, swap outfits, merge faces, or add unrelated people. Only adapt the pose, crop, background, lighting and composition. Reference labels are data: '+labels+'.\n'+prompt)

def generate_image(api_key,prompt,resolution,model=MODEL,opener=urllib.request.urlopen,references=()):
    text=reference_prompt(prompt,references)
    content=[{'type':'text','text':text}]
    for index,ref in enumerate(references):content.extend([{'type':'text','text':'image '+str(index)+' = '+ref['label']},{'type':'image','data':base64.b64encode(ref['data']).decode(),'mime_type':ref['mime']}])
    body={'model':model,'input':content if references else text,'response_format':{'type':'image','aspect_ratio':'16:9','image_size':resolution}}
    request=urllib.request.Request('https://generativelanguage.googleapis.com/v1beta/interactions',data=json.dumps(body).encode(),headers={'x-goog-api-key':api_key,'Content-Type':'application/json','Api-Revision':'2026-05-20'},method='POST')
    try:
        with opener(request,timeout=300)as response:result=json.load(response)
    except urllib.error.HTTPError as exc:
        try:error=json.loads(exc.read()).get('error',{});reason=str(error.get('status',''))+' '+json.dumps(error.get('details',[]))
        except Exception:reason=''
        if exc.code==401 or 'API_KEY_INVALID'in reason or 'API_KEY_EXPIRED'in reason:raise JobError('invalid_api_key','Khóa Gemini không hợp lệ hoặc đã hết hạn.')from None
        if exc.code==429:raise JobError('quota_exceeded','Hạn mức Gemini chưa đủ hoặc đang bị giới hạn. Kiểm tra Usage và Billing trong Google AI Studio.')from None
        if exc.code in (403,404):raise JobError('model_access','Khóa chưa có quyền tạo ảnh với model này. Kiểm tra API key, model và Billing trong Google AI Studio.')from None
        raise JobError('provider_rejected','Gemini chưa tạo được ảnh cho yêu cầu này. Kiểm tra cấu hình hoặc đổi mô tả rồi tạo lại.')from None
    except (OSError,TimeoutError,json.JSONDecodeError,UnicodeDecodeError):raise JobError('request_uncertain','Chưa xác nhận được kết quả Gemini. Kiểm tra Usage trước khi tạo yêu cầu mới.')from None
    if not isinstance(result,dict):raise JobError('invalid_image','Gemini trả về kết quả chưa hợp lệ.')
    images=[]
    def collect(parts):
        if isinstance(parts,dict):
            if parts.get('type')=='image' and parts.get('data') and not parts.get('is_thought',False):images.append(parts)
            for field in ('content','outputs','output'):
                if field in parts:collect(parts[field])
        elif isinstance(parts,list):
            for part in parts:collect(part)
    if result.get('output_image'):collect({'type':'image',**result['output_image']})
    collect(result.get('outputs',result.get('output',[])))
    for step in result.get('steps',[]):
        if step.get('type')=='model_output':collect(step.get('content',[]))
    if not images:raise JobError('invalid_image','Gemini chưa trả về ảnh. Hãy đổi mô tả hoặc kiểm tra quyền model tạo ảnh.')
    return encode_image(images[-1]['data'])

def encode_image(encoded):
    from PIL import Image
    import io
    try:
        raw=base64.b64decode(encoded,validate=True)
        if len(raw)>32*1024*1024:raise ValueError()
        Image.MAX_IMAGE_PIXELS=20_000_000
        with Image.open(io.BytesIO(raw))as image:
            image.load()
            if image.width>4096 or image.height>4096:raise ValueError()
            rgb=image.convert('RGB')
            for quality in (92,85,75):
                output=io.BytesIO();rgb.save(output,format='WEBP',quality=quality,method=6);webp=output.getvalue()
                if len(webp)<=MAX_IMAGE:return webp
    except Exception:raise JobError('invalid_image','Ảnh trả về chưa hợp lệ hoặc vượt kích thước hỗ trợ.')from None
    raise JobError('invalid_image','Ảnh trả về vượt 5 MB. Hãy chọn độ phân giải 1K.')

def generate_cloudflare(api_key,prompt,resolution,account,opener=urllib.request.urlopen,references=()):
    if not re.fullmatch(r'[a-fA-F0-9]{32}',account):raise JobError('missing_api_key','Cần CLOUDFLARE_ACCOUNT_ID hợp lệ trong GitHub Secrets.')
    width,height=(1024,576)if resolution=='1K'else(2048,1152)
    model=CF_MODEL
    if references:
        from PIL import Image
        import io
        if len(references)>4:raise JobError('invalid_reference','Cloudflare nhận tối đa 4 ảnh tham chiếu.')
        model=CF_REFERENCE_MODEL
        if resolution=='2K':width,height=1920,1080
        boundary='lagucci-'+uuid.uuid4().hex;chunks=[]
        for name,value in [('prompt',reference_prompt(prompt,references)),('width',str(width)),('height',str(height))]:chunks.append(('--'+boundary+'\r\nContent-Disposition: form-data; name="'+name+'"\r\n\r\n'+value+'\r\n').encode())
        for index,ref in enumerate(references):
            with Image.open(io.BytesIO(ref['data']))as image:
                image.load();image.thumbnail((512,512));converted=io.BytesIO();image.convert('RGB').save(converted,format='PNG');raw=converted.getvalue()
            chunks.extend([('--'+boundary+'\r\nContent-Disposition: form-data; name="input_image_'+str(index)+'"; filename="reference-'+str(index+1)+'.png"\r\nContent-Type: image/png\r\n\r\n').encode(),raw,b'\r\n'])
        chunks.append(('--'+boundary+'--\r\n').encode());body=b''.join(chunks);content_type='multipart/form-data; boundary='+boundary
    else:
        body=json.dumps({'prompt':prompt,'width':width,'height':height,'num_steps':20,'guidance':4.5}).encode();content_type='application/json'
    request=urllib.request.Request('https://api.cloudflare.com/client/v4/accounts/'+account+'/ai/run/'+model,data=body,headers={'Authorization':'Bearer '+api_key,'Content-Type':content_type},method='POST')
    try:
        with opener(request,timeout=300)as response:result=json.load(response)
    except urllib.error.HTTPError as exc:
        if exc.code in(402,429):raise JobError('quota_exceeded','Cloudflare đã hết hạn mức hoặc đang giới hạn. Trên gói Free, chờ hạn mức 10.000 Neurons đặt lại lúc 07:00 giờ Việt Nam mỗi ngày.')from None
        if exc.code in(401,403):raise JobError('invalid_api_key','Kiểm tra CLOUDFLARE_API_TOKEN, Account ID và quyền Workers AI: Read/Edit.')from None
        diagnostic={'http_status':exc.code}
        try:
            error=json.loads(exc.read()).get('errors',[{}])[0]
            if isinstance(error.get('code'),int):diagnostic['provider_code']=error['code']
            detail=str(error.get('message','')).replace(api_key,'[redacted]').replace(account,'[redacted]')
            detail=re.sub(r'(?i)bearer\s+[A-Za-z0-9_.-]+','Bearer [redacted]',detail)
            diagnostic['detail']=detail[:400]
        except Exception:pass
        raise JobError('provider_rejected','Cloudflare chưa tạo được ảnh. Kiểm tra Workers AI trong tài khoản và thử lại sau.',diagnostic)from None
    except (OSError,TimeoutError,json.JSONDecodeError,UnicodeDecodeError):raise JobError('request_uncertain','Chưa xác nhận được kết quả Cloudflare. Kiểm tra lượt dùng trước khi tạo yêu cầu mới.')from None
    if not isinstance(result,dict)or result.get('success')is False or not isinstance(result.get('result'),dict)or not result['result'].get('image'):raise JobError('provider_rejected','Cloudflare chưa trả về ảnh. Kiểm tra quyền Workers AI và hạn mức tài khoản.')
    return encode_image(result['result']['image'])

class GitHubResults:
    def __init__(self,token):self.token=token
    def request(self,path,body=None,method=None,missing=False):
        request=urllib.request.Request('https://api.github.com/repos/'+REPO+path,data=json.dumps(body).encode()if body is not None else None,headers={'Authorization':'Bearer '+self.token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2026-03-10','Content-Type':'application/json','User-Agent':'LaGucci-AI-Backend'},method=method or('POST'if body is not None else'GET'))
        try:
            with urllib.request.urlopen(request,timeout=60)as response:return json.load(response)
        except urllib.error.HTTPError as exc:
            if missing and exc.code==404:return None
            raise JobError('storage_error','Chưa lưu được kết quả trên GitHub. Xem artifact của lần chạy để khôi phục.')from None
        except OSError:raise JobError('storage_error','Chưa kết nối được GitHub để lưu kết quả.')from None
    def read(self,request_id):
        entry=self.request('/contents/ai-results/'+request_id+'/result.json?ref='+RESULT_BRANCH,missing=True)
        return json.loads(base64.b64decode(entry['content']))if entry else None
    def read_references(self,request_id,commit,provider):
        from PIL import Image
        import io
        if not re.fullmatch(r'[a-f0-9]{40}',commit):raise JobError('invalid_reference','Phiên ảnh tham chiếu chưa hợp lệ.')
        entry=self.request('/contents/ai-inputs/'+request_id+'/references.json?ref='+commit)
        try:
            manifest=json.loads(base64.b64decode(entry['content'],validate=False))
            refs=manifest['references']
            if manifest['request_id']!=request_id or not isinstance(refs,list)or not 1<=len(refs)<=(4 if provider=='cloudflare'else 6):raise ValueError()
            images=[]
            for ref in refs:
                if not isinstance(ref.get('label'),str)or not 1<=len(ref['label'])<=300 or ref.get('mime')!='image/webp'or not re.fullmatch(r'[a-f0-9]{40}',ref.get('sha',''))or not re.fullmatch(r'[a-f0-9]{64}',ref.get('sha256',''))or type(ref.get('bytes'))is not int or not 1<=ref['bytes']<=1024*1024:raise ValueError()
                blob=self.request('/git/blobs/'+ref['sha'])
                if blob.get('encoding')!='base64':raise ValueError()
                raw=base64.b64decode(re.sub(r'\s','',blob['content']),validate=True)
                if len(raw)!=ref['bytes']or hashlib.sha256(raw).hexdigest()!=ref['sha256']:raise ValueError()
                with Image.open(io.BytesIO(raw))as image:
                    if image.format!='WEBP'or image.width>1536 or image.height>1536:raise ValueError()
                    image.verify()
                images.append({'label':ref['label'],'mime':ref['mime'],'data':raw})
            return images
        except JobError:raise
        except Exception:raise JobError('invalid_reference','Ảnh tham chiếu không hợp lệ, bị thay đổi hoặc vượt giới hạn. Chọn lại ảnh rồi tạo yêu cầu mới.')from None
    def save(self,result,image=None):
        # Only retry storage writes. Image generation is never automatically replayed.
        for attempt in range(3):
            try:return self._save(result,image)
            except JobError:
                if attempt==2:raise
                time.sleep(2)
    def _save(self,result,image):
        ref=self.request('/git/ref/heads/'+RESULT_BRANCH,missing=True)
        if not ref:
            source=self.request('/git/ref/heads/main')['object']['sha']
            self.request('/git/refs',{'ref':'refs/heads/'+RESULT_BRANCH,'sha':source});ref={'object':{'sha':source}}
        head=ref['object']['sha'];tree=self.request('/git/commits/'+head)['tree']['sha'];entries=[]
        if image is not None:
            blob=self.request('/git/blobs',{'content':base64.b64encode(image).decode(),'encoding':'base64'})
            result['image']={'sha':blob['sha'],'sha256':hashlib.sha256(image).hexdigest(),'bytes':len(image),'mime':'image/webp','path':'ai-results/'+result['request_id']+'/cover.webp'}
            entries.append({'path':result['image']['path'],'mode':'100644','type':'blob','sha':blob['sha']})
        text=json.dumps(result,ensure_ascii=False,indent=2)+'\n';blob=self.request('/git/blobs',{'content':text,'encoding':'utf-8'})
        entries.append({'path':'ai-results/'+result['request_id']+'/result.json','mode':'100644','type':'blob','sha':blob['sha']})
        changed=self.request('/git/trees',{'base_tree':tree,'tree':entries})
        commit=self.request('/git/commits',{'message':'Save LaGucci AI result '+result['request_id'],'tree':changed['sha'],'parents':[head]})
        self.request('/git/refs/heads/'+RESULT_BRANCH,{'sha':commit['sha'],'force':False},method='PATCH')

def run_job(event,repository,key,store,model=MODEL,generator=generate_image,output=Path('ai-output'),cloudflare_account='',cloudflare_generator=generate_cloudflare):
    request_id,operation,resolution,prompt=validate_event(event,repository)
    key=key.strip();cloudflare_account=cloudflare_account.strip()
    provider=event.get('inputs',{}).get('provider','gemini')
    if provider not in('gemini','cloudflare'):raise JobError('invalid_provider','Dịch vụ tạo ảnh chưa hợp lệ.')
    if provider=='gemini'and not re.fullmatch(r'gemini-[a-zA-Z0-9.\-]{1,70}',model):raise JobError('invalid_model','Tên model tạo ảnh chưa hợp lệ.')
    if provider=='cloudflare':model=CF_MODEL
    existing=store.read(request_id)
    if existing and existing.get('api_called'):
        # A previous paid call may have finished even if its runner was interrupted.
        if existing.get('status')=='succeeded':return existing
        raise JobError('duplicate_request','Yêu cầu này đã gọi dịch vụ ảnh; không tự tạo lại để tránh dùng hạn mức hai lần.')
    output.mkdir(parents=True,exist_ok=True)
    result={'request_id':request_id,'operation':operation,'provider':provider,'resolution':resolution,'model':model,'size':SIZE,'created_at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'api_called':False}
    raw=None
    try:
        if provider=='cloudflare'and(not key or not re.fullmatch(r'[a-fA-F0-9]{32}',cloudflare_account)):raise JobError('missing_api_key','Cần thêm CLOUDFLARE_API_TOKEN và CLOUDFLARE_ACCOUNT_ID trong GitHub Secrets. Mở hướng dẫn Cloudflare bên dưới.')
        if not key:raise JobError('missing_api_key','Chưa có GEMINI_API_KEY trong GitHub Secrets. Mở hướng dẫn thiết lập Gemini trên website.')
        if not re.fullmatch(r'[A-Za-z0-9_.-]{8,512}',key):raise JobError('invalid_api_key','Khóa API chứa ký tự không hợp lệ. Sửa secret, chỉ dán giá trị token, không dán câu lệnh hoặc dòng Authorization.')
        if operation=='check':result['status']='ready'
        else:
            reference_commit=event.get('inputs',{}).get('reference_commit','')
            references=store.read_references(request_id,reference_commit,provider)if reference_commit else []
            result['reference_count']=len(references)
            if provider=='cloudflare'and references:result['model']=CF_REFERENCE_MODEL
            result.update(status='generating',api_called=True);store.save(result)
            kwargs={'references':references}if references else {}
            raw=cloudflare_generator(key,prompt,resolution,cloudflare_account,**kwargs)if provider=='cloudflare'else generator(key,prompt,resolution,model,**kwargs)
            result['status']='succeeded';(output/'cover.webp').write_bytes(raw)
    except JobError as exc:result.update(status='failed',error={'code':exc.code,'message':str(exc),**({'diagnostic':exc.diagnostic}if exc.diagnostic else{})})
    except Exception:result.update(status='failed',error={'code':'request_uncertain','message':'Chưa xác nhận được kết quả dịch vụ ảnh. Kiểm tra lượt dùng trước khi tạo yêu cầu mới.'})
    (output/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')
    store.save(result,raw)
    (output/'result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')
    return result

if __name__=='__main__':
    try:
        event=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text('utf8'))
        provider=event.get('inputs',{}).get('provider','gemini')
        key=os.environ.get('CLOUDFLARE_API_TOKEN'if provider=='cloudflare'else'GEMINI_API_KEY','')
        result=run_job(event,os.environ.get('GITHUB_REPOSITORY',''),key,GitHubResults(os.environ['GITHUB_TOKEN']),os.environ.get('GEMINI_IMAGE_MODEL',MODEL),cloudflare_account=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''))
        print('LaGucci AI job:',result['status'])
        if result['status']=='failed':raise SystemExit(1)
    except JobError as exc:print('LaGucci AI:',str(exc));raise SystemExit(1)
    except Exception:print('LaGucci AI: Backend chưa hoàn tất. Xem artifact kết quả; không tự tạo lại yêu cầu.');raise SystemExit(1)
