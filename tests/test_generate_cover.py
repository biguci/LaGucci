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
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
from generate_cover import run_job,generate_image,generate_cloudflare,validate_event,JobError

class Store:
    def __init__(self):self.items={};self.saves=[]
    def read(self,key):return self.items.get(key)
    def save(self,result,image=None):self.items[result['request_id']]=copy.deepcopy(result);self.saves.append((copy.deepcopy(result),image))

class CoverJobs(unittest.TestCase):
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

if __name__=='__main__':unittest.main()
