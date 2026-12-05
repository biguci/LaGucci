// A dependency-free ZIP writer for owner-selected files. Stored entries, UTF-8.
const encoder=new TextEncoder();
const table=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let j=0;j<8;j++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function header(size){const raw=new Uint8Array(size);return {raw,view:new DataView(raw.buffer)};}
export async function makeZip(entries){
  const parts=[],central=[];let offset=0,centralSize=0;
  if(entries.length>65535)throw Error('Quá nhiều file trong bộ đăng.');
  const seen=new Set();
  for(const [path,input]of entries){
    if(!path||path.startsWith('/')||path.includes('\\')||path.split('/').some(p=>!p||p==='..'||p==='.')||seen.has(path))throw Error('Đường dẫn bộ đăng không hợp lệ.');seen.add(path);
    const name=encoder.encode(path),data=input instanceof Blob?new Uint8Array(await input.arrayBuffer()):encoder.encode(String(input));
    if(name.length>65535||data.length>0xffffffff)throw Error('File vượt giới hạn ZIP.');
    const crc=crc32(data),local=header(30),v=local.view;v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);
    v.setUint16(12,0x21,true);
    const dir=header(46),d=dir.view;d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x0800,true);d.setUint16(14,0x21,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
    parts.push(local.raw,name,data);central.push(dir.raw,name);offset+=30+name.length+data.length;centralSize+=46+name.length;
  }
  const end=header(22),e=end.view;e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...parts,...central,end.raw],{type:'application/zip'});
}
