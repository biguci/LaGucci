import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSkins,randomSelection,buildCoverPrompt,buildCloudflarePrompt,LAYOUTS} from '../public/assets/cover-prompt.js';

test('Cloudflare uses a compact English cover brief with the selected skins and exact count',()=>{
  const rows=parseSkins('Hayate | Thứ nguyên vệ thần | 13215\nBillow | Okarun | 59903');
  const prompt=buildCloudflarePrompt({rows,selected:rows.map(row=>row.key),layout:'hotpick',count:25,headline:'MOD PACK',version:'R17',game:'AOV',badges:'iOS, ZIP, .3105'});
  assert.match(prompt,/25 SKIN/);assert.match(prompt,/Hayate — Thứ nguyên vệ thần/);assert.match(prompt,/Billow — Okarun/);assert.match(prompt,/TYPOGRAPHY/);assert.ok(prompt.length<2500);
});

test('Skin lists accept editor rows, Vietnamese separators, IDs and HOK labels',()=>{
  const rows=parseSkins('1. Billow | Okarun | 59903\n• Nakroth — Killua (15012)\n[HOK] Edras: Vấn Tâm Kiếm\nHayate - Thứ nguyên vệ thần - 13215\nViolet: Quán quân 2026\nBillow | OKARUN | 59903');
  assert.equal(rows.length,5);assert.equal(rows[0].hero,'Billow');assert.equal(rows[0].skin,'Okarun');assert.equal(rows[0].id,'59903');
  assert.equal(rows[1].hero,'Nakroth');assert.equal(rows[1].id,'15012');assert.equal(rows[2].game,'HOK');assert.equal(rows[2].skin,'Vấn Tâm Kiếm');assert.equal(rows[3].id,'13215');assert.equal(rows[4].skin,'Quán quân 2026');assert.equal(rows[4].id,'');
});
test('Random selection is bounded, unique and leaves the input list unchanged',()=>{
  const rows=parseSkins(Array.from({length:20},(_,i)=>`Tướng ${i} | Skin ${i} | ${12000+i}`).join('\n')),original=structuredClone(rows);
  const chosen=randomSelection(rows,99,()=>.3);assert.equal(chosen.length,6);assert.equal(new Set(chosen).size,6);assert.deepEqual(rows,original);assert.deepEqual(randomSelection([],3),[]);
});
test('All cover templates keep the pack count and selected lead character',()=>{
  const rows=parseSkins('Billow | Okarun | 59903\nNakroth | Killua | 15012\nHayate | Thứ nguyên vệ thần | 13215');
  for(const layout of Object.keys(LAYOUTS)){
    const selected=layout==='portrait'?[rows[1].key]:[rows[1].key,rows[0].key];
    const prompt=buildCoverPrompt({rows,selected,layout,count:120,game:'AOV + HOK',version:'R17',badges:'iOS, Cam +75%'});
    assert.match(prompt,/LaGucci/);assert.match(prompt,/120 SKIN/);assert.match(prompt,/1920 × 1080/);assert.match(prompt,/1\. "Nakroth — Killua"/);assert.match(prompt,/Cam \+75%/);assert.ok(!prompt.includes('120 FPS'));assert.match(prompt,/Thứ nguyên vệ thần/);
  }
});
test('No chosen skin, invalid count and multi-character portraits are rejected',()=>{
  const rows=parseSkins('Airi | Búp bê Mộng mị\nBillow | Okarun');
  assert.throws(()=>buildCoverPrompt({rows,selected:[],count:20}),/Chọn ít nhất/);
  assert.throws(()=>buildCoverPrompt({rows,selected:[rows[0].key],count:0}),/Số skin/);
  assert.throws(()=>buildCoverPrompt({rows,selected:rows.map(r=>r.key),layout:'portrait',count:2}),/một skin/);
});
test('Long lists are capped and original names remain quoted data',()=>{
  const rows=parseSkins(Array.from({length:300},(_,i)=>`Tướng ${i} | Skin ${i}`).join('\n'));assert.equal(rows.length,250);
  const odd=parseSkins('Tướng | Skin "đặc biệt" <img>');
  const prompt=buildCoverPrompt({rows:odd,selected:[odd[0].key],count:1});assert.ok(prompt.includes('\\"đặc biệt\\"'));assert.match(prompt,/dữ liệu nhân vật/);
});
