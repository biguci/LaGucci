// Explicit end-to-end verification on a QA branch, never on the public main branch.
// Credentials come from the owner's existing gh keychain session, only in memory.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const {chromium}=await import(process.env.LAGUCCI_PLAYWRIGHT_MODULE||'playwright-core');
if(process.env.LAGUCCI_LIVE_TEST!=='1')throw Error('Set LAGUCCI_LIVE_TEST=1 to authorize the QA-branch test.');
let secret='',browser;
try{
  secret=execFileSync(process.env.LAGUCCI_GH||'gh',['auth','token','--hostname','github.com'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const api=async(route,body)=>{const r=await fetch('https://api.github.com/repos/biguci/LaGucci'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+secret,Accept:'application/vnd.github+json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});assert.ok(r.ok,'GitHub QA request returned '+r.status);return r.json();};
  const main=await api('/git/ref/heads/main'),branch='codex/admin-upload-qa-'+Date.now();
  await api('/git/refs',{ref:'refs/heads/'+branch,sha:main.object.sha});
  browser=await chromium.launch({headless:true,...(process.env.LAGUCCI_BROWSER?{executablePath:process.env.LAGUCCI_BROWSER}:process.platform==='win32'?{channel:'msedge'}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1050}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const source=await fs.readFile('public/assets/github-admin.js','utf8');
  await page.route('**/assets/github-admin.js',route=>route.fulfill({contentType:'application/javascript',body:source.replace("BRANCH='main'",`BRANCH='${branch}'`)}));
  await page.goto('http://127.0.0.1:4173/LaGucci/admin.html');
  await page.evaluate(value=>{document.querySelector('#adminToken').value=value;},secret);await page.locator('#adminLoginButton').click();
  await page.waitForFunction(()=>!document.querySelector('#adminWorkspace').hidden||!document.querySelector('#loginError').hidden,{},{timeout:60000});assert.equal(await page.locator('#loginError').isVisible(),false,await page.locator('#loginError').textContent());
  assert.equal(await page.locator('#adminIdentity').textContent(),'biguci');
  assert.equal(await page.evaluate(value=>JSON.stringify(localStorage).includes(value)||JSON.stringify(sessionStorage).includes(value),secret),false);
  await page.locator('#newPack').click();await page.locator('#title').fill('Kiểm tra đăng trực tiếp');await page.locator('#packId').fill('qa-direct-upload');
  // This test pack remains unpublished, on the isolated QA branch.
  await page.locator('#coverFile').setInputFiles('public/assets/airi.jpg');
  await page.locator('#zipFile').setInputFiles('public/downloads/LaGucci_R16_20Skin_Cam75_MayManh.zip');await page.waitForFunction(()=>document.querySelector('#zipInfo').textContent.includes('Đã chọn'));
  await page.locator('#f3105File').setInputFiles('public/downloads/LaGucci_R16_20Skin_Cam75_MayManh.3105');await page.waitForFunction(()=>document.querySelector('#f3105Info').textContent.includes('Đã chọn'));
  await page.locator('#publishDirect').click();await page.locator('#publishedCommit').waitFor({timeout:180000});
  const commitURL=await page.locator('#publishedCommit').getAttribute('href'),head=await api('/git/ref/heads/'+branch),commit=await api('/git/commits/'+head.object.sha),tree=await api('/git/trees/'+commit.tree.sha+'?recursive=1');
  const content=await api('/contents/public/data/packs.json?ref='+encodeURIComponent(branch)),data=JSON.parse(Buffer.from(content.content,'base64').toString('utf8'));
  const pack=data.packs.find(p=>p.id==='qa-direct-upload');assert.ok(pack&&!pack.published);
  const files=[['public/'+pack.coverImage,'public/assets/airi.jpg'],...pack.files.map(f=>['public/'+f.url,'public/downloads/LaGucci_R16_20Skin_Cam75_MayManh.'+f.format])];
  for(const [uploaded,original]of files){const raw=await fs.readFile(original),expected=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');assert.equal(tree.tree.find(f=>f.path===uploaded)?.sha,expected);}
  const afterMain=await api('/git/ref/heads/main');assert.equal(afterMain.object.sha,main.object.sha,'QA must not change main');
  assert.deepEqual(errors,[]);await fs.mkdir('.qa',{recursive:true});await page.screenshot({path:'.qa/admin-authenticated-live.png',fullPage:true});
  await page.locator('#adminLogout').click();assert.equal(await page.locator('#adminWorkspace').isVisible(),false);assert.equal(await page.locator('#adminToken').inputValue(),'');
  const result={ok:true,authenticated_user:'biguci',branch,commit:head.object.sha,commit_url:commitURL,cover_zip_3105_direct_upload:true,all_three_file_hashes_verified:true,main_unchanged:true,token_not_in_browser_storage:true,logout_cleared_session:true,console_errors:0};
  await fs.writeFile('.qa/live-admin-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}catch(error){console.error(String(error.stack||error).split(secret||'\0').join('[redacted]'));process.exitCode=1;}
finally{secret='';if(browser)await browser.close();}
