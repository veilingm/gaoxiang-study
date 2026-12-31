# -*- coding: utf-8 -*-
"""把 155MB 教材 PDF 按章节拆分成 25 个分册（卷首 + 24 章，每册都远小于 50MB），
上传到 Supabase 私有存储桶 textbook（仅 owner 可读），删除旧的 4 大分册。
所有配置从仓库外运行环境 ~/.gaoxiang-study/secrets.json 读取；脚本不把任何密钥写入仓库。"""
import json, os, re, sys, time, uuid, urllib.request, urllib.error

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '_vendor'))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import pymupdf

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PDF_PATH = os.path.normpath(os.path.join(os.path.dirname(BASE), '软考高项-信息系统项目管理师', '02_考纲与教材', '4625 软考高级信息系统项目管理师教程（第4版）.pdf'))
OUT_DIR = os.path.join(os.path.expanduser('~'), '.gaoxiang-study', 'textbook_parts')
SEC = os.path.join(os.path.expanduser('~'), '.gaoxiang-study', 'secrets.json')
cfg = json.load(open(SEC, encoding='utf-8'))
URL = cfg['url'].rstrip('/')
KEY = cfg['anonKey']
PAT = cfg['pat']
REF = URL.split('//')[1].split('.')[0]
OLD_FILES = ['textbook_part1.pdf', 'textbook_part2.pdf', 'textbook_part3.pdf', 'textbook_part4.pdf']
LIMIT = 52428800

# 读章节起始页（来自 data/textbook-data.js）
tb_js = open(os.path.join(BASE, 'data', 'textbook-data.js'), encoding='utf-8').read()
tb_json = json.loads(tb_js[tb_js.index('window.GK_DATA.textbook = ') + len('window.GK_DATA.textbook = '):].strip().rstrip(';'))
TOTAL = tb_json['totalPages']
chapters = sorted(tb_json['chapters'], key=lambda c: c['no'])
assert len(chapters) == 24 and all(c.get('pdfPage') for c in chapters)

PARTS = []
first_ch_page = chapters[0]['pdfPage']
if first_ch_page > 1:
    PARTS.append({'file': 'textbook_front.pdf', 'label': '卷首·目录', 'chapterNo': 0,
                  'startPage': 1, 'endPage': first_ch_page - 1, 'chapters': '封面/前言/目录'})
for i, c in enumerate(chapters):
    start = c['pdfPage']
    end = (chapters[i + 1]['pdfPage'] - 1) if i + 1 < len(chapters) else TOTAL
    PARTS.append({'file': f'textbook_ch{c["no"]:02d}.pdf', 'label': f'第{c["no"]}章 {c["title"]}', 'chapterNo': c['no'],
                  'startPage': start, 'endPage': end, 'chapters': f'第{c["no"]}章'})
print('parts planned:', len(PARTS), '| coverage:', PARTS[0]['startPage'], '-', PARTS[-1]['endPage'])


def mgmt(sql):
    r = urllib.request.Request(
        f'https://api.supabase.com/v1/projects/{REF}/database/query',
        data=json.dumps({'query': sql}).encode('utf-8'), method='POST',
        headers={'Authorization': 'Bearer ' + PAT, 'Content-Type': 'application/json', 'User-Agent': 'gk-textbook'},
    )
    try:
        with urllib.request.urlopen(r, timeout=90) as resp:
            txt = resp.read().decode('utf-8', 'replace')
            return json.loads(txt) if txt.strip() else []
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'SQL failed ({e.code}) on [{sql[:100]}]: {e.read().decode("utf-8","replace")[:400]}')


def req(method, url, headers=None, data=None, timeout=180):
    r = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


rows = mgmt('select id::text as id from auth.users;')
assert len(rows) == 1, rows
OWNER_UID = rows[0]['id']

# ---------- 1. split by chapter ----------
if os.path.isdir(OUT_DIR):
    for f in os.listdir(OUT_DIR):
        try: os.remove(os.path.join(OUT_DIR, f))
        except OSError: pass
os.makedirs(OUT_DIR, exist_ok=True)
src = pymupdf.open(PDF_PATH)
print('splitting PDF', src.page_count, 'pages into', len(PARTS), 'chapter parts …')
t_all = time.time()
for p in PARTS:
    out = os.path.join(OUT_DIR, p['file'])
    nd = pymupdf.open()
    nd.insert_pdf(src, from_page=p['startPage'] - 1, to_page=p['endPage'] - 1)
    nd.set_metadata({'title': f"信息系统项目管理师教程（第4版）{p['label']}", 'author': ''})
    nd.save(out, garbage=3, deflate=True)
    nd.close()
    size = os.path.getsize(out)
    p['sizeMB'] = round(size / 1048576, 2)
    assert size <= LIMIT, f"{p['file']} exceeds 50MB: {size}"
src.close()
print(f'  done in {time.time()-t_all:.1f}s | sizes MB: min={min(p["sizeMB"] for p in PARTS)} max={max(p["sizeMB"] for p in PARTS)} total={round(sum(p["sizeMB"] for p in PARTS),1)}')
for p in PARTS:
    print(f"  - {p['file']:22s} P{p['startPage']:>3d}-{p['endPage']:<3d} {p['sizeMB']:>6.2f} MB  {p['label']}")

# ---------- 2. temp policy for upload/delete ----------
print('adding temp upload policy …')
mgmt("insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('textbook', 'textbook', false, 52428800, array['application/pdf']) on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];")
mgmt('drop policy if exists "gk_textbook_tmp_all" on storage.objects;')
mgmt("create policy \"gk_textbook_tmp_all\" on storage.objects for all to authenticated using (bucket_id = 'textbook') with check (bucket_id = 'textbook');")

# ---------- 3. temp user ----------
email = f'gk-upload-{uuid.uuid4().hex[:10]}@example.com'
pw = 'GkUpload!2026'
st, _, body = req('POST', URL + '/auth/v1/signup', {'apikey': KEY, 'Content-Type': 'application/json'}, json.dumps({'email': email, 'password': pw}).encode())
j = json.loads(body)
tok = j.get('access_token') or (j.get('session') or {}).get('access_token')
tmp_uid = (j.get('user') or {}).get('id') or ((j.get('session') or {}).get('user') or {}).get('id')
assert tok and tmp_uid, f'signup failed: {st} {body[:200]}'
print('temp user ready')

# ---------- 4. delete old 4 big parts (storage API, removes actual objects) ----------
existing = [o['name'] for o in mgmt("select name from storage.objects where bucket_id='textbook';")]
old_to_delete = [n for n in existing if n in OLD_FILES]
if old_to_delete:
    st, _, body = req('DELETE', f'{URL}/storage/v1/object/textbook', {
        'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json',
    }, json.dumps({'prefixes': old_to_delete}).encode())
    print('delete old parts ->', st, body[:200])
else:
    print('no old parts to delete')

# ---------- 5. upload new chapter parts ----------
for p in PARTS:
    data = open(os.path.join(OUT_DIR, p['file']), 'rb').read()
    t0 = time.time()
    st, hdr, body = req('POST', f"{URL}/storage/v1/object/textbook/{p['file']}", {
        'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/pdf', 'x-upsert': 'true',
    }, data)
    assert st in (200, 201), f"upload {p['file']} failed {st}: {body[:200]}"
    print(f"  uploaded {p['file']} ({p['sizeMB']} MB, {time.time()-t0:.1f}s)")

# ---------- 6. verify signed URL for a chapter part ----------
test_part = next(p for p in PARTS if p['file'] == 'textbook_ch10.pdf')
st, _, body = req('POST', f"{URL}/storage/v1/object/sign/textbook/{test_part['file']}", {
    'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json',
}, json.dumps({'expiresIn': 3600}).encode())
signed = (json.loads(body) or {}).get('signedURL')
if signed:
    st2, hdr2, b2 = req('GET', URL + '/storage/v1' + signed, {'Range': 'bytes=0-1023'})
    print('signed URL range GET ch10:', st2, '| len:', len(b2), '| magic:', b2[:5], '| content-range:', hdr2.get('Content-Range') or hdr2.get('content-range'))
else:
    print('sign failed:', st, body[:200])

# ---------- 7. finalize ----------
print('finalizing …')
mgmt(f"update storage.objects set owner = '{OWNER_UID}'::uuid where bucket_id = 'textbook';")
mgmt('drop policy if exists "gk_textbook_tmp_all" on storage.objects;')
mgmt(f"delete from auth.users where id = '{tmp_uid}'::uuid;")
objs = mgmt("select name, (metadata->>'size')::bigint as size from storage.objects where bucket_id='textbook' order by name;")
print('remote objects count:', len(objs), '| names:', [o['name'] for o in objs][:3], '...', [o['name'] for o in objs][-2:])
assert len(objs) == len(PARTS) and not any(o['name'] in OLD_FILES for o in objs)
print('policies:', mgmt("select policyname, cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'gk_textbook%';"))
print('auth users:', mgmt('select id::text as id, email from auth.users;'))

# ---------- 8. write metadata js + cleanup local temp parts ----------
meta = {'bucket': 'textbook', 'expiresIn': 21600,
        'parts': [{'file': p['file'], 'label': p['label'], 'chapterNo': p['chapterNo'], 'startPage': p['startPage'],
                   'endPage': p['endPage'], 'chapters': p['chapters'], 'sizeMB': p['sizeMB']} for p in PARTS]}
out_js = os.path.join(BASE, 'data', 'textbook-parts.js')
with open(out_js, 'w', encoding='utf-8', newline='\n') as f:
    f.write('// 云端教材按章分册元数据（25 个分册存放于你的私有 Supabase Storage 桶 textbook，代码仓库不含 PDF 本体）\n')
    f.write('window.GK_TEXTBOOK_PARTS = ' + json.dumps(meta, ensure_ascii=False) + ';\n')
print('wrote', out_js)
for f in os.listdir(OUT_DIR):
    os.remove(os.path.join(OUT_DIR, f))
os.rmdir(OUT_DIR)
print('removed local temp split dir')
