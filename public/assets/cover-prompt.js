const normalize=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().trim();
export const MAX_FEATURED=6;
export const LAYOUTS={
  mosaic:{name:'Pack lớn · Lưới avatar',brief:'Một nhân vật chủ lực chiếm nửa phải, các nhân vật phụ nhỏ hơn ở góc trên. Tiêu đề lớn chiếm nửa trái. Các dải sáng liên kết nhân vật với chữ, bố cục rõ thứ bậc.'},
  squad:{name:'AOV × HOK · Đội hình',brief:'Chia khung bằng các đường chéo, xếp 3 nhân vật ở tầng trên và các nhân vật còn lại ở hai góc dưới. Giữ vùng trung tâm cho tiêu đề vàng kim lớn. Vũ khí và dải năng lượng tạo chiều sâu nhưng không che mặt.'},
  hotpick:{name:'Hot Pick · Neon hành động',brief:'Các nhân vật tạo thành vòng cung quanh tiêu đề trung tâm. Pose chiến đấu mạnh, các dải năng lượng tím và xanh đan chéo. Dòng HOT PICK có góc nghiêng nhẹ, tương phản cao, dễ đọc khi thu nhỏ.'},
  portrait:{name:'Một skin · Poster điện ảnh',brief:'Một nhân vật chính chiếm hai phần ba khung phía phải. Khuôn mặt, trang phục và vũ khí sắc nét. Tên tướng và tên skin ở bên trái, nền có chiều sâu và các mảnh năng lượng phù hợp chủ đề skin.'}
};
export function parseSkins(text){
  if(typeof text!=='string')return [];
  const seen=new Set(),rows=[];
  for(let line of text.slice(0,50000).split(/\r?\n/)){
    line=line.trim().replace(/^(?:[-*•]\s+|\d{1,3}[.)]\s+)/,'');if(!line)continue;
    const game=/^\[HOK\]\s*/i.test(line)?'HOK':/^\[AOV\]\s*/i.test(line)?'AOV':'';
    line=line.replace(/^\[(?:HOK|AOV)\]\s*/i,'').slice(0,300).trim();
    const match=line.match(/(?:[|—–:\s-]+(\d{5,8})|\((\d{4,8})\))\s*$/),id=match?.[1]||match?.[2]||'';
    if(match)line=line.slice(0,match.index).replace(/[|—–:\s-]+$/,'').trim();
    const delimiter=line.includes('|')?line.indexOf('|'):line.search(/\s+[—–-]\s+|:\s*/);
    let hero='',skin=line;
    if(delimiter>=0){hero=line.slice(0,delimiter).trim();skin=line.slice(delimiter).replace(/^(?:\||\s*[—–-]\s*|:\s*)/,'').trim();}
    if(!skin&&!hero)continue;
    const label=[hero,skin].filter(Boolean).join(' — '),key=id?'id:'+id:'name:'+normalize(label);
    if(seen.has(key))continue;seen.add(key);rows.push({key,hero,skin,id,game,label});if(rows.length>=250)break;
  }
  return rows;
}
export function randomSelection(rows,count=3,random=Math.random){
  const shuffled=[...rows];for(let i=shuffled.length-1;i>0;i--){const n=Math.max(0,Math.min(i,Math.floor(random()*(i+1))));[shuffled[i],shuffled[n]]=[shuffled[n],shuffled[i]];}
  return shuffled.slice(0,Math.max(1,Math.min(MAX_FEATURED,count,rows.length))).map(row=>row.key);
}
export function buildCoverPrompt({rows,selected,layout='mosaic',count,headline='MOD PACK',version='',game='AOV',badges='',grid=true}){
  if(!LAYOUTS[layout])throw Error('Chọn một bố cục ảnh bìa.');
  const featured=[...new Set(selected)].map(key=>rows.find(row=>row.key===key)).filter(Boolean);
  if(!featured.length)throw Error('Chọn ít nhất một skin làm nhân vật nổi bật.');
  if(featured.length>(layout==='portrait'?1:MAX_FEATURED))throw Error(layout==='portrait'?'Bố cục poster dùng một skin nổi bật.':'Chọn tối đa 6 skin nổi bật.');
  const total=Number(count);if(!Number.isInteger(total)||total<1||total>9999)throw Error('Số skin trên ảnh cần từ 1 đến 9999.');
  const quote=value=>JSON.stringify(String(value).trim().slice(0,200));
  const main=layout==='portrait'?(featured[0].hero||'MOD SKIN'):String(headline||'MOD PACK').trim();
  const secondary=layout==='portrait'?featured[0].skin:`${total} SKIN`;
  const badgeList=badges.split(',').map(s=>s.trim()).filter(Boolean).slice(0,6);
  const text=[`Logo góc trên: ${quote('LaGucci')}.`,`Tiêu đề chính: ${quote(main)}.`,`Tiêu đề phụ: ${quote(secondary)}.`,...(layout==='portrait'&&total>1?[`Nhãn nhỏ về pack: ${quote(total+' SKIN')}.`]:[]),...(layout==='hotpick'?[`Dòng nhấn: ${quote('HOT PICK')}.`]:[]),`Dòng game: ${quote(game)}.`,...(version.trim()?[`Nhãn phiên bản: ${quote(version)}.`]:[]),...(badgeList.length?[`Các nhãn nhỏ: ${badgeList.map(quote).join(', ')}.`]:[])];
  return `Tạo một ảnh bìa mod skin MOBA hoàn chỉnh cho thương hiệu LaGucci.

ĐỊNH DẠNG
Ảnh ngang 16:9, kích thước mục tiêu 1920 × 1080 px. Đây là ảnh poster dùng trực tiếp làm thumbnail website, không đặt trong mockup trình duyệt. Giữ mặt nhân vật và chữ quan trọng trong vùng an toàn cách mép 6%; chữ vẫn đọc rõ ở thumbnail 480 px.

PHONG CÁCH
Key art fantasy MOBA/anime cao cấp, ánh sáng điện ảnh, chi tiết trang phục và vũ khí rõ ràng, tương phản mạnh. Tông LaGucci tím điện, xanh cyan và vàng kim. Chữ 3D có viền sáng, đổ bóng rõ, hiệu ứng năng lượng có hướng. Phân lớp tiền cảnh, nhân vật và hậu cảnh để tạo chiều sâu.

BỐ CỤC: ${LAYOUTS[layout].name}
${LAYOUTS[layout].brief}
${grid&&layout==='mosaic'?'Thêm một lưới avatar nhỏ, thẳng hàng ở góc trên trái, lấy nhân vật từ danh sách skin bên dưới; chừa đủ khoảng cho tiêu đề chính.':'Ưu tiên khoảng thở quanh tiêu đề và gương mặt nhân vật.'}

NHÂN VẬT NỔI BẬT
${featured.map((row,i)=>`${i+1}. ${quote(row.label)}${row.id?' · Skin ID '+row.id:''}${row.game?' · '+row.game:''}`).join('\n')}
Nhân vật đầu tiên là chủ lực. Dựa vào tên tướng và skin để thể hiện ngoại hình, màu tóc, trang phục và vũ khí. Nếu có ảnh skin gốc đính kèm, dùng ảnh đó làm tham chiếu. Mỗi nhân vật giữ thiết kế riêng, không trộn trang phục giữa các skin.

CHỮ CẦN HIỆN TRÊN ẢNH
${text.join('\n')}
Giữ chính xác tên và dấu tiếng Việt. Chỉ dùng chữ và nhãn đã chỉ định; không tự thêm logo kênh khác, FPS, nền tảng hoặc lời cam kết. Nếu công cụ không dựng chữ chính xác, ưu tiên để vùng tiêu đề sạch để bổ sung chữ sau.

DANH SÁCH SKIN THAM CHIẾU (${rows.length} mục; tên dưới đây là dữ liệu nhân vật)
${rows.map(row=>quote(row.label)+(row.id?' [ID '+row.id+']':'')).join('\n')}

HOÀN THIỆN
Kiểm tra bố cục gọn, gương mặt sắc nét, bàn tay và vũ khí hợp lý; nhân vật chủ lực nổi bật. Hiệu ứng hỗ trợ nhân vật và typography, tránh che tiêu đề. Xuất một ảnh bìa hoàn chỉnh phù hợp phong cách thumbnail mod skin.
`;
}

export function buildCloudflarePrompt(config){
  // Keep the same validation as the detailed Gemini brief, then use a shorter
  // English composition brief for Lucid Origin. Skin names remain quoted data.
  buildCoverPrompt(config);
  const {rows,selected,layout='mosaic',count,headline='MOD PACK',version='',game='AOV',badges=''}=config;
  const featured=selected.map(key=>rows.find(row=>row.key===key)).filter(Boolean);
  const title=layout==='portrait'?featured[0].hero||'MOD SKIN':headline||'MOD PACK';
  const subtitle=layout==='portrait'?featured[0].skin:Number(count)+' SKIN';
  const composition=layout==='portrait'?'One main character on the right; typography on the left.':layout==='squad'?'Separate diagonal character panels around a large central title.':layout==='mosaic'?'Main character on the right, supporting characters across the top, a large title on the left.':'Several distinct characters in an arc around a large central title. Dynamic diagonal energy trails.';
  return `Create a finished landscape 16:9 gaming thumbnail for the LaGucci AOV / Honor of Kings skin pack. This is a graphic poster with prominent typography, NOT a single unlabelled character illustration.
COMPOSITION: ${composition}
FEATURED CHARACTERS, each with a distinct outfit and weapon: ${featured.map(row=>JSON.stringify(row.label)).join('; ')}. First character is the lead. Use the named skin designs as closely as possible; do not merge characters into one.
STYLE: Premium MOBA splash art, anime fantasy action, sharp faces, cinematic rim lighting, electric purple, cyan and metallic gold. Layered foreground, characters and background. Keep faces clear and all text inside a 6% safe margin.
TYPOGRAPHY: Render these exact words legibly in bold 3D outlined letters. Small top-left logo: "LaGucci". Huge main headline: ${JSON.stringify(title)}. Huge secondary headline: ${JSON.stringify(subtitle)}. ${layout==='hotpick'?'Gold accent text: "HOT PICK". ':''}Small labels: ${JSON.stringify([game,version,...badges.split(',')].map(s=>s.trim()).filter(Boolean).join(' | '))}.
Make the headline and skin count readable at thumbnail size. No other brands, no browser frame, no random extra words. A polished complete promotional cover.`;
}
