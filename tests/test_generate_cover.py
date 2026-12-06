import base64
import copy
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock
import urllib.error
import uuid
import hashlib
from email.parser import BytesParser
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from generate_cover import run_job,generate_image,generate_cloudflare,validate_event,GitHubResults,JobError,CF_REFERENCE_MODEL

class Store:
    def __init__(self):self.items={};self.saves=[]
    def read(self,key):return self.items.get(key)
    def save(self,result,image=None):self.items[result['request_id']]=copy.deepcopy(result);self.saves.append((copy.deepcopy(result),image))

class CoverJobs(unittest.TestCase):
    def reference(self):
        from PIL import Image
        output=io.BytesIO();Image.new('RGB',(1024,512),'purple').save(output,format='WEBP')
        return {'label':'Airi — Kiếm Vũ','mime':'image/webp','data':output.getvalue()}
    def event(self,operation='generate'):
        return {'sender':{'login':'biguci'},'inputs':{'request_id':str(uuid.uuid4()),'operation':operation,'resolution':'1K','prompt':'Tạo ảnh bìa LaGucci theo danh sách skin.'}}
    def test_missing_secret_and_check_never_call_image_api(self):
        with tempfile.TemporaryDirectory()as directory:
            generator=Mock();store=Store()
            missing=run_job(self.event(),'biguci/LaGucci','',store,generator=generator,output=Path(directory))
            self.assertEqual(missing['error']['code'],'missing_api_key');self.assertFalse(missing['api_called'])
            ready=run_job(self.event('check'),'biguci/LaGucci','test-only',store,generator=generator,output=Path(directory))
            self.assertEqual(ready['status'],'ready');generator.assert_not_called()
    def test_wrong_actor_repo_and_injected_request_id_rejected(self):
        event=self.event();event['sender']['login']='visitor'
        with self.assertRaises(JobError):validate_event(event,'biguci/LaGucci')
        event=self.event();event['inputs']['request_id']='../outside'
        with self.assertRaises(JobError):validate_event(event,'biguci/LaGucci')
        with self.assertRaises(JobError):validate_event(self.event(),'someone/else')
    def test_success_and_duplicate_never_generate_twice(self):
        with tempfile.TemporaryDirectory()as directory:
            store=Store();event=self.event();generator=Mock(return_value=b'fake-webp')
            result=run_job(event,'biguci/LaGucci','test-only',store,generator=generator,output=Path(directory))
            self.assertEqual(result['status'],'succeeded');self.assertTrue(store.saves[0][0]['api_called'])
            run_job(event,'biguci/LaGucci','test-only',store,generator=generator,output=Path(directory));generator.assert_called_once()
    def test_uncertain_attempt_is_not_replayed(self):
        store=Store();event=self.event();store.items[event['inputs']['request_id']]={'api_called':True,'status':'generating'};generator=Mock()
        with self.assertRaises(JobError):run_job(event,'biguci/LaGucci','test-only',store,generator=generator)
        generator.assert_not_called()
    def test_gemini_response_encoded_as_webp_and_key_only_in_header(self):
        from PIL import Image
        output=io.BytesIO();Image.new('RGB',(160,90),'purple').save(output,format='PNG')
        response={'steps':[{'type':'model_output','content':[{'type':'image','data':base64.b64encode(output.getvalue()).decode(),'mime_type':'image/png'}]}]}
        def opener(request,timeout):
            self.assertEqual(request.full_url,'https://generativelanguage.googleapis.com/v1beta/interactions')
            self.assertNotIn('test-secret',request.data.decode());self.assertEqual(request.get_header('X-goog-api-key'),'test-secret')
            self.assertEqual(json.loads(request.data)['response_format']['aspect_ratio'],'16:9')
            return io.BytesIO(json.dumps(response).encode())
        result=generate_image('test-secret','Create a LaGucci cover.','1K',opener=opener)
        self.assertEqual(result[:4],b'RIFF');self.assertEqual(result[8:12],b'WEBP')
    def test_provider_error_does_not_echo_credentials(self):
        def opener(request,timeout):raise urllib.error.HTTPError(request.full_url,429,'error',{},io.BytesIO(b'{"error":{"status":"RESOURCE_EXHAUSTED"}}'))
        with self.assertRaises(JobError)as caught:generate_image('private-test-secret','Create cover','1K',opener=opener)
        self.assertEqual(caught.exception.code,'quota_exceeded');self.assertNotIn('private-test-secret',str(caught.exception))
    def test_cloudflare_diagnostic_removes_credentials(self):
        def opener(request,timeout):raise urllib.error.HTTPError(request.full_url,400,'error',{},io.BytesIO(json.dumps({'errors':[{'code':5006,'message':'Bad input private-test-secret account '+('a'*32)+' Bearer sensitive-token'}]}).encode()))
        with self.assertRaises(JobError)as caught:generate_cloudflare('private-test-secret','Create cover','1K','a'*32,opener=opener)
        diagnostic=json.dumps(caught.exception.diagnostic);self.assertIn('5006',diagnostic);self.assertNotIn('private-test-secret',diagnostic);self.assertNotIn('sensitive-token',diagnostic);self.assertNotIn('a'*32,diagnostic)
    def test_cloudflare_configuration_and_dispatch_do_not_fall_back_to_paid_gemini(self):
        with tempfile.TemporaryDirectory()as directory:
            event=self.event();event['inputs']['provider']='cloudflare';store=Store();gemini=Mock();cloudflare=Mock(return_value=b'webp')
            result=run_job(event,'biguci/LaGucci','',store,generator=gemini,cloudflare_generator=cloudflare,output=Path(directory))
            self.assertEqual(result['error']['code'],'missing_api_key');gemini.assert_not_called();cloudflare.assert_not_called()
            event=self.event();event['inputs']['provider']='cloudflare'
            result=run_job(event,'biguci/LaGucci','test-only',store,generator=gemini,cloudflare_generator=cloudflare,cloudflare_account='a'*32,output=Path(directory))
            self.assertEqual(result['status'],'succeeded');self.assertEqual(result['provider'],'cloudflare');gemini.assert_not_called();cloudflare.assert_called_once()
    def test_cloudflare_wide_image_request_keeps_secret_in_header(self):
        from PIL import Image
        output=io.BytesIO();Image.new('RGB',(160,90),'purple').save(output,format='PNG')
        def opener(request,timeout):
            self.assertEqual(request.get_header('Authorization'),'Bearer private-test-secret');self.assertNotIn('private-test-secret',request.full_url)
            body=json.loads(request.data);self.assertEqual((body['width'],body['height']),(1024,576));self.assertNotIn('private-test-secret',str(body))
            return io.BytesIO(json.dumps({'success':True,'result':{'image':base64.b64encode(output.getvalue()).decode()}}).encode())
        result=generate_cloudflare('private-test-secret','LaGucci','1K','a'*32,opener=opener);self.assertEqual(result[8:12],b'WEBP')
    def test_secret_trailing_newlines_are_removed_and_embedded_headers_rejected(self):
        with tempfile.TemporaryDirectory()as directory:
            event=self.event();event['inputs']['provider']='cloudflare';generator=Mock(return_value=b'webp')
            result=run_job(event,'biguci/LaGucci','  test-only\r\n',Store(),cloudflare_account='a'*32+'\n',cloudflare_generator=generator,output=Path(directory))
            self.assertEqual(result['status'],'succeeded');self.assertEqual(generator.call_args.args[0],'test-only')
            event=self.event();event['inputs']['provider']='cloudflare';generator.reset_mock()
            result=run_job(event,'biguci/LaGucci','bad\nprivate-secret',Store(),cloudflare_account='a'*32,cloudflare_generator=generator,output=Path(directory))
            self.assertEqual(result['error']['code'],'invalid_api_key');self.assertFalse(result['api_called']);self.assertNotIn('private-secret',json.dumps(result));generator.assert_not_called()
    def test_cloudflare_reference_model_receives_binary_images_in_correct_fields(self):
        from PIL import Image
        reference=self.reference()
        def opener(request,timeout):
            self.assertTrue(request.full_url.endswith(CF_REFERENCE_MODEL));self.assertNotIn(b'private-test-secret',request.data)
            message=BytesParser().parsebytes(('Content-Type: '+request.get_header('Content-type')+'\r\nMIME-Version: 1.0\r\n\r\n').encode()+request.data)
            parts={part.get_param('name',header='content-disposition'):part.get_payload(decode=True)for part in message.get_payload()}
            self.assertEqual(parts['width'],b'1920');self.assertEqual(parts['height'],b'1080');self.assertIn('Airi — Kiếm Vũ',parts['prompt'].decode());self.assertIn(b'Preserve',parts['prompt'])
            with Image.open(io.BytesIO(parts['input_image_0']))as image:self.assertEqual(image.size,(512,256))
            return io.BytesIO(json.dumps({'success':True,'result':{'image':base64.b64encode(reference['data']).decode()}}).encode())
        raw=generate_cloudflare('private-test-secret','Make a cover','2K','a'*32,opener=opener,references=[reference]);self.assertEqual(raw[8:12],b'WEBP')
    def test_gemini_reference_model_receives_actual_image_bytes_and_skin_label(self):
        reference=self.reference()
        def opener(request,timeout):
            parts=json.loads(request.data)['input'];self.assertIn('Preserve',parts[0]['text']);self.assertEqual(parts[1]['text'],'image 0 = Airi — Kiếm Vũ');self.assertEqual(base64.b64decode(parts[2]['data']),reference['data']);self.assertEqual(parts[2]['mime_type'],'image/webp')
            return io.BytesIO(json.dumps({'output_image':{'data':base64.b64encode(reference['data']).decode()}}).encode())
        raw=generate_image('private-test-secret','Make a cover','1K',opener=opener,references=[reference]);self.assertEqual(raw[8:12],b'WEBP')
    def test_staged_reference_integrity_is_checked_before_provider_is_called(self):
        reference=self.reference();raw=reference['data'];request_id=str(uuid.uuid4());commit='a'*40;sha=hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
        manifest={'request_id':request_id,'references':[{'label':reference['label'],'sha':sha,'sha256':hashlib.sha256(raw).hexdigest(),'bytes':len(raw),'mime':'image/webp'}]}
        storage=GitHubResults('test-only');storage.request=Mock(side_effect=lambda path:{'content':base64.b64encode(json.dumps(manifest).encode()).decode()}if'/contents/'in path else {'encoding':'base64','content':base64.b64encode(raw).decode()})
        images=storage.read_references(request_id,commit,'cloudflare');self.assertEqual(images,[reference])
        manifest['references'][0]['sha256']='0'*64
        with self.assertRaises(JobError):storage.read_references(request_id,commit,'cloudflare')
    def test_job_uses_reference_model_and_never_silently_generates_without_references(self):
        with tempfile.TemporaryDirectory()as directory:
            reference=self.reference();event=self.event();event['inputs'].update(provider='cloudflare',reference_commit='a'*40);store=Store();store.read_references=Mock(return_value=[reference]);generator=Mock(return_value=b'webp')
            result=run_job(event,'biguci/LaGucci','test-only',store,cloudflare_account='a'*32,cloudflare_generator=generator,output=Path(directory))
            self.assertEqual(result['model'],CF_REFERENCE_MODEL);self.assertEqual(result['reference_count'],1);self.assertEqual(generator.call_args.kwargs['references'],[reference])
            event=self.event();event['inputs'].update(provider='cloudflare',reference_commit='b'*40);store.read_references=Mock(side_effect=JobError('invalid_reference','Ảnh bị thay đổi'));generator.reset_mock()
            result=run_job(event,'biguci/LaGucci','test-only',store,cloudflare_account='a'*32,cloudflare_generator=generator,output=Path(directory))
            self.assertFalse(result['api_called']);generator.assert_not_called();self.assertEqual(result['error']['code'],'invalid_reference')

if __name__=='__main__':unittest.main()
