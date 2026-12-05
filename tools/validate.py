"""Validate local download paths, sizes, hashes, covers and catalog integrity."""
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
from urllib.parse import unquote,urlsplit

ROOT=Path(__file__).resolve().parents[1]/'public'
def local(raw):
    split=urlsplit(raw)
    if split.scheme or split.netloc:
        assert split.scheme in ('http','https'),'Unsafe URL: '+raw
        return None
    path=(ROOT/unquote(split.path)).resolve()
    assert path.is_relative_to(ROOT.resolve()),'Path outside public: '+raw
    assert path.is_file(),'Missing file: '+raw
    return path

def main():
    data=json.loads((ROOT/'data/packs.json').read_text('utf8'));assert data['schemaVersion']==1
    ids=set();checks=0
    for pack in data['packs']:
        assert pack['id']not in ids;ids.add(pack['id'])
        assert pack['quality']in ('high','low')
        assert pack['title'].strip()and 0<=pack['camera']<=150 and pack['skinCount']>=1
        if pack.get('published',True):assert pack['files'],'Published pack needs downloads'
        for image in ([pack['coverImage']]if pack.get('coverImage')else pack.get('portraits',[])):local(image)
        for item in [*pack['files'],*([pack['backup']]if pack.get('backup')else[])]:
            path=local(item['url'])
            if path:
                if item.get('bytes')is not None:assert path.stat().st_size==item['bytes'],path.name+' size mismatch'
                if item.get('sha256'):assert hashlib.sha256(path.read_bytes()).hexdigest()==item['sha256'],path.name+' hash mismatch'
                if item.get('format')=='3105':assert path.read_bytes().startswith(b'3105PATCH\0bplist00'),path.name+' is not 3105'
                checks+=1
    class Assets(HTMLParser):
        def handle_starttag(self,tag,attrs):
            attrs=dict(attrs)
            for key in ('src','href'):
                if key in attrs:
                    value=attrs[key]
                    if not value or value.startswith(('#','http:','https:'))or value=='./':continue
                    local(value)
    for page in ('index.html','admin.html'):Assets().feed((ROOT/page).read_text('utf8'))
    print(f'PASS: {len(ids)} packs; {checks} local downloads; all hashes, paths and HTML assets valid.')

if __name__=='__main__':main()
