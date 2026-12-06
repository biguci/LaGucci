import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {makeZip} from '../public/assets/zip.js';
const {chromium}=await import(process.env.LAGUCCI_PLAYWRIGHT_MODULE||'playwright-core');

const base=process.env.LAGUCCI_TEST_URL||'http://127.0.0.1:4173/LaGucci/';
await fs.mkdir('.qa',{recursive:true});
const fixture=await makeZip([['Resources/1.64.1/test.bytes',new Blob(['LaGucci test bytes'])]]);
await fs.writeFile('.qa/qa-pack.zip',new Uint8Array(await fixture.arrayBuffer()));
const browser=await chromium.launch({headless:true,...(process.env.LAGUCCI_BROWSER?{executablePath:process.env.LAGUCCI_BROWSER}:process.platform==='win32'?{channel:'msedge'}:{})});
const context=await browser.newContext({viewport:{width:1440,height:1080},acceptDownloads:true});
const page=await context.newPage(),errors=[],failed=[];
page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&!r.url().startsWith('https://api.github.com/'))failed.push(r.url()+':'+r.status());});
try{
  await page.goto(base);await page.locator('.pack-card').first().waitFor();await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('.pack-card').count(),2);
  await page.getByRole('button',{name:'ZIP',exact:true}).click();assert.equal(await page.locator('.pack-card').count(),2);
  await page.getByRole('button',{name:'.3105',exact:true}).click();assert.equal(await page.locator('.pack-card').count(),2);
  await page.getByRole('button',{name:'Tất cả pack',exact:true}).click();
  await page.locator('#search').fill('khong-co-pack-nay');assert.equal(await page.locator('.pack-card').count(),0);assert.equal(await page.locator('#emptyState').isVisible(),true);
  await page.locator('#clearFilters').click();assert.equal(await page.locator('.pack-card').count(),2);
  const manifest=await (await page.request.get(base+'data/packs.json')).json();
  await page.locator('#search').fill(manifest.packs[0].skins[0].hero_name);assert.equal(await page.locator('.pack-card').count(),2);await page.locator('#search').fill('');
  await page.locator('[data-pack-id]').first().click();assert.equal(await page.locator('#packDialog').isVisible(),true);
  assert.equal(await page.locator('.download-option').count(),2);
  assert.equal(await page.locator('.backup-link').count(),0);
  const downloadEvent=page.waitForEvent('download');await page.getByRole('link',{name:'Tải .3105',exact:true}).click();const download=await downloadEvent;await download.saveAs('.qa/downloaded.3105');assert.match((await fs.readFile('.qa/downloaded.3105')).subarray(0,18).toString(),/^3105PATCH\0bplist00/);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#packDialog').isVisible(),false);
  for(const [name,width,height]of [['desktop',1440,1080],['tablet',768,1024],['mobile',390,844],['small-mobile',360,740]]){
    await page.setViewportSize({width,height});await page.screenshot({path:'.qa/'+name+'.png',fullPage:true});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' horizontal overflow');
    await page.locator('[data-pack-id]').first().click();assert.ok(await page.locator('#packDialog').evaluate(el=>el.getBoundingClientRect().width<=innerWidth),'dialog overflow');await page.keyboard.press('Escape');
  }
  await page.locator('#motionToggle').click();assert.equal(await page.locator('#motionToggle').getAttribute('aria-pressed'),'false');await page.reload();await page.locator('.pack-card').first().waitFor();assert.equal(await page.locator('#motionToggle').getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('img').evaluateAll(images=>images.filter(i=>!i.complete||!i.naturalWidth).length),0);
  const unsafe=await page.evaluate(async()=>{const {safeURL}=await import('./assets/core.js');return safeURL('javascript:alert(1)');});assert.equal(unsafe,null);
  // The catalog/editor test uses an isolated GitHub fixture; real API publication
  // is verified separately on a QA branch with the owner's authorized credential.
  const adminToken='browser_fixture_admin_token_only';
  const generatedBytes=await fs.readFile('public/assets/landscape.webp'),generatedSHA=createHash('sha1').update('blob '+generatedBytes.length+'\0').update(generatedBytes).digest('hex');let imageJob=null,referenceManifest=null;
  await page.route('https://api.github.com/**',async route=>{
    const request=route.request(),url=new URL(request.url());let data;
    const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,OPTIONS'};
    if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
    if(request.headers().authorization!=='Bearer '+adminToken)return route.fulfill({status:401,headers,json:{message:'Bad credentials'}});
    if(url.pathname==='/user')data={login:'biguci'};
    else if(url.pathname==='/repos/biguci/LaGucci')data={full_name:'biguci/LaGucci',permissions:{push:true}};
    else if(url.pathname.endsWith('/actions/workflows/generate-cover.yml/dispatches')){imageJob=JSON.parse(request.postData()).inputs;return route.fulfill({status:204,headers});}
    else if(url.pathname.endsWith('/actions/workflows/generate-cover.yml'))data={id:1};
    else if(url.pathname.includes('/contents/ai-results/')){const result={request_id:imageJob.request_id,status:imageJob.operation==='check'?'ready':'succeeded',image:{sha:generatedSHA,sha256:createHash('sha256').update(generatedBytes).digest('hex'),bytes:generatedBytes.length,mime:'image/webp'}};data={content:Buffer.from(JSON.stringify(result)).toString('base64')};}
    else if(url.pathname.endsWith('/git/blobs/'+generatedSHA))data={encoding:'base64',content:generatedBytes.toString('base64')};
    else if(url.pathname.endsWith('/git/blobs')){const body=JSON.parse(request.postData()),raw=Buffer.from(body.content,body.encoding==='base64'?'base64':'utf8');try{const item=JSON.parse(raw.toString());if(item.references)referenceManifest=item;}catch{}data={sha:createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex')};}
    else if(url.pathname.endsWith('/git/commits/fixture-head'))data={tree:{sha:'fixture-tree'}};
    else if(url.pathname.endsWith('/git/trees'))data={sha:'b'.repeat(40)};
    else if(url.pathname.endsWith('/git/commits'))data={sha:'c'.repeat(40)};
    else if(url.pathname.includes('/git/refs/heads/'))data={};
    else if(url.pathname.includes('/git/ref/heads/'))data={object:{sha:'fixture-head'}};
    else if(url.pathname.includes('/contents/'))data={sha:'fixture-catalog',encoding:'base64',content:Buffer.from(JSON.stringify(manifest)).toString('base64')};
    else throw Error('Unexpected fixture request '+url.pathname);
    return route.fulfill({status:200,headers,json:data});
  });
  async function login(){await page.locator('#adminToken').fill(adminToken);await page.locator('#adminLoginButton').click();await page.waitForFunction(()=>!document.querySelector('#adminWorkspace').hidden||!document.querySelector('#loginError').hidden);assert.equal(await page.locator('#loginError').isVisible(),false,await page.locator('#loginError').textContent());}
  await page.goto(base+'admin.html');assert.equal(await page.locator('#adminWorkspace').isVisible(),false);await page.locator('#adminToken').fill('invalid_token_for_fixture_only');await page.locator('#adminLoginButton').click();await page.locator('#loginError').waitFor();assert.equal(await page.locator('#adminWorkspace').isVisible(),false);await login();
  await page.locator('#coverAIStudio > summary').click();await page.locator('#loadPackSkins').click();assert.equal(await page.locator('#aiSkinPicker input').count(),manifest.packs[0].skins.length);assert.match(await page.locator('#aiPromptOutput').inputValue(),/20 SKIN/);
  await page.locator('#aiPickCount').selectOption('4');await page.locator('#randomCoverSkins').click();assert.equal(await page.locator('#aiSkinPicker input:checked').count(),4);
  await page.locator('#aiLayout').selectOption('portrait');assert.equal(await page.locator('#aiSkinPicker input:checked').count(),1);
  await page.locator('#aiSkinList').fill('Billow | Okarun | 59903\nNakroth — Killua (15012)\n[HOK] Edras: Vấn Tâm Kiếm');await page.locator('#aiLayout').selectOption('hotpick');await page.locator('#aiGame').selectOption('AOV + HOK');await page.locator('#aiCountAuto').uncheck();await page.locator('#aiCount').fill('120');
  const generated=await page.locator('#aiPromptOutput').inputValue();assert.match(generated,/120 SKIN/);assert.match(generated,/HOT PICK/);assert.match(generated,/LaGucci/);assert.match(generated,/Billow — Okarun/);assert.ok(!generated.includes(adminToken));
  assert.equal(await page.locator('#aiProvider').inputValue(),'cloudflare');assert.equal(await page.locator('#aiUseReferences').isChecked(),true);
  await page.locator('#generateAICover').click();assert.match(await page.locator('#aiJobStatus').textContent(),/Cần tải ảnh gốc/);assert.equal(imageJob,null);
  await page.locator('#aiReferenceList input[type=file]').first().setInputFiles('public/assets/billow.jpg');await page.waitForFunction(()=>document.querySelector('#aiReferenceStatus').textContent.startsWith('1/1'));assert.equal(await page.locator('#aiReferenceList img').count(),1);
  await page.locator('#generateAICover').click();await page.locator('#aiGeneratedResult').waitFor();await page.locator('#useGeneratedCover').click();assert.match(await page.locator('#coverImage').inputValue(),/LaGucci-AI-.*\.webp/);assert.equal(imageJob.operation,'generate');assert.equal(imageJob.provider,'cloudflare');assert.equal(imageJob.reference_commit,'c'.repeat(40));assert.equal(referenceManifest.references[0].label,'Billow — Okarun');assert.equal(referenceManifest.request_id,imageJob.request_id);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__coverPromptCopied=text;}}}));await page.locator('#copyCoverPrompt').click();assert.equal(await page.evaluate(()=>window.__coverPromptCopied),generated);
  const promptDownloadEvent=page.waitForEvent('download');await page.locator('#downloadCoverPrompt').click();const promptDownload=await promptDownloadEvent;await promptDownload.saveAs('.qa/cover-prompt.txt');assert.equal(await fs.readFile('.qa/cover-prompt.txt','utf8'),generated);
  const coverChooser=page.waitForEvent('filechooser');await page.locator('#chooseAICover').click();await (await coverChooser).setFiles('public/assets/airi.jpg');assert.match(await page.locator('#coverImage').inputValue(),/^assets\/user\//);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'AI prompt mobile overflow');await page.locator('#coverAIStudio').screenshot({path:'.qa/cover-studio-mobile.png'});
  await page.waitForFunction(()=>localStorage.getItem('lagucci-cover-prompts-v1')?.includes('120'));await page.locator('#adminList button').nth(1).click();assert.equal(await page.locator('#aiReferenceList img').count(),0);await page.locator('#adminList button').first().click();assert.match(await page.locator('#aiPromptOutput').inputValue(),/120 SKIN/);assert.equal(await page.locator('#aiReferenceList img').count(),1);
  await page.locator('#newPack').click();
  assert.equal(await page.locator('#published').isChecked(),true);assert.match(await page.locator('#visibilityNotice').textContent(),/hiển thị công khai/);assert.equal(await page.locator('#backupFile').isVisible(),false);
  await page.locator('#title').fill('Pack QA Tiếng Việt');await page.locator('#packId').fill('qa-tieng-viet');await page.locator('#published').check();
  await page.locator('#zipFile').setInputFiles('.qa/qa-pack.zip');await page.waitForFunction(()=>document.querySelector('#zipInfo').textContent.includes('Đã chọn'));
  await page.locator('#skinRows').fill('Billow | Okarun | 59903');await page.getByRole('button',{name:'Lưu vào bản nháp',exact:true}).click();await page.locator('.draft-backup summary').click();
  assert.equal(await page.locator('#editorError').isVisible(),false);
  const exportedEvent=page.waitForEvent('download');await page.locator('#exportBundle').click();const exported=await exportedEvent;await exported.saveAs('.qa/author-bundle.zip');
  assert.equal(await page.evaluate(t=>JSON.stringify(localStorage).includes(t),adminToken),false);
  await page.reload();assert.equal(await page.locator('#adminWorkspace').isVisible(),false);await login();assert.match(await page.locator('#adminList').textContent(),/Pack QA Tiếng Việt/);await page.locator('.draft-backup summary').click();
  await page.getByRole('button',{name:/Pack QA Tiếng Việt/}).click();await page.locator('#exportBundle').click();assert.match(await page.locator('#toast').textContent(),/chọn lại/);
  await page.locator('#zipFile').setInputFiles('.qa/qa-pack.zip');await page.waitForFunction(()=>document.querySelector('#zipInfo').textContent.includes('Đã chọn'));await page.getByRole('button',{name:'Lưu vào bản nháp',exact:true}).click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'admin mobile horizontal overflow');
  await page.screenshot({path:'.qa/admin-mobile.png',fullPage:true});
  // A static public page never sees the owner's local draft.
  await page.goto(base);await page.locator('.pack-card').first().waitFor();assert.equal(await page.locator('.pack-card').count(),2);
  const reducedContext=await browser.newContext({reducedMotion:'reduce'}),reduced=await reducedContext.newPage();await reduced.goto(base);await reduced.locator('.pack-card').first().waitFor();assert.equal(await reduced.locator('#motionToggle').getAttribute('aria-pressed'),'false');await reducedContext.close();
  assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
  const result={ok:true,search_filters:true,real_3105_download:true,responsive_widths:[1440,768,390,360],modal_and_keyboard:true,admin_auth_fixture_gate:true,token_not_stored:true,cover_prompt_templates:true,random_featured_skins:true,generated_cover_selection_fixture:true,prompt_copy_download_and_cover_picker:true,cover_prompt_prefs_restored:true,owner_draft_and_file_bundle:true,lost_draft_file_guard:true,local_draft_not_public:true,images_and_console:'passed',reduced_motion:true};
  await fs.writeFile('.qa/browser-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await browser.close();}
