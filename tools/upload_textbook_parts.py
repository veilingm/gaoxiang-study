# -*- coding: utf-8 -*-
"""把 155MB 教材 PDF 拆成 4 个 <50MB 分册，上传到 Supabase 私有存储桶 textbook（仅 owner 可读）。
所有配置从仓库外运行环境 ~/.gaoxiang-study/secrets.json 读取；脚本不把任何密钥写入仓库。"""
import json, os, sys, time, uuid, urllib.request, urllib.error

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

# 4 parts split on chapter boundaries (PDF 1-indexed inclusive)
PARTS = [
    {'file': 'textbook_part1.pdf', 'label': '第 1 册', 'startPage': 1, 'endPage': 197, 'chapters': '卷首 ~ 第5章'},
    {'file': 'textbook_part2.pdf', 'label': '第 2 册', 'startPage': 198, 'endPage': 394, 'chapters': '第6章 ~ 第12章'},
    {'file': 'textbook_part3.pdf', 'label': '第 3 册', 'startPage': 395, 'endPage': 569, 'chapters': '第13章 ~ 第18章'},
    {'file': 'textbook_part4.pdf', 'label': '第 4 册', 'startPage': 570, 'endPage': 752, 'chapters': '第19章 ~ 第24章'},
]
LIMIT = 52428800  # 50MB
OWNER_UID = None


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
        err = e.read().decode('utf-8', 'replace')
        raise RuntimeError(f'SQL failed ({e.code}) on [{sql[:120]}]: {err[:500]}')


def req(method, url, headers=None, data=None, timeout=180):
    r = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read()


# ---------- 0. owner uid ----------
rows = mgmt('select id::text as id, email from auth.users;')
print('auth users:', rows)
assert len(rows) == 1, 'expected exactly 1 owner user'
OWNER_UID = rows[0]['id']
print('owner uid:', OWNER_UID)

# ---------- 1. split PDF ----------
os.makedirs(OUT_DIR, exist_ok=True)
src = pymupdf.open(PDF_PATH)
print('splitting PDF', src.page_count, 'pages …')
for p in PARTS:
    out = os.path.join(OUT_DIR, p['file'])
    t0 = time.time()
    if not os.path.exists(out) or os.path.getsize(out) == 0:
        nd = pymupdf.open()
        nd.insert_pdf(src, from_page=p['startPage'] - 1, to_page=p['endPage'] - 1)
        nd.set_metadata({'title': f"信息系统项目管理师教程（第4版）{p['label']}（PDF 第{p['startPage']}–{p['endPage']}页）", 'author': ''})
        nd.save(out, garbage=3, deflate=True)
        nd.close()
    size = os.path.getsize(out)
    p['sizeMB'] = round(size / 1048576, 2)
    print(f"  {p['file']}: pages {p['startPage']}-{p['endPage']}, {p['sizeMB']} MB ({time.time()-t0:.1f}s)")
    assert size <= LIMIT, f"{p['file']} exceeds 50MB: {size}"
src.close()

# ---------- 2. bucket + temp policies ----------
print('creating bucket & policies …')
sql_stmts = [
    "insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('textbook', 'textbook', false, 52428800, array['application/pdf']) on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];",
    'drop policy if exists "gk_textbook_tmp_all" on storage.objects;',
    'create policy "gk_textbook_tmp_all" on storage.objects for all to authenticated using (bucket_id = \'textbook\') with check (bucket_id = \'textbook\');',
    'drop policy if exists "gk_textbook_owner_select" on storage.objects;',
    "create policy \"gk_textbook_owner_select\" on storage.objects for select to authenticated using (bucket_id = 'textbook' and auth.uid() = '" + OWNER_UID + "'::uuid);",
]
for s in sql_stmts:
    print('  ->', s[:90].replace('\n', ' '), '=>', mgmt(s))

# ---------- 3. temp user + upload ----------
email = f'gk-upload-{uuid.uuid4().hex[:10]}@example.com'
pw = 'GkUpload!2026'
st, _, body = req('POST', URL + '/auth/v1/signup', {'apikey': KEY, 'Content-Type': 'application/json'}, json.dumps({'email': email, 'password': pw}).encode())
j = json.loads(body)
tok = j.get('access_token') or (j.get('session') or {}).get('access_token')
tmp_uid = (j.get('user') or {}).get('id') or ((j.get('session') or {}).get('user') or {}).get('id')
assert tok and tmp_uid, f'temp signup failed: {st} {body[:300]}'
print('temp upload account ready:', tmp_uid)

for p in PARTS:
    out = os.path.join(OUT_DIR, p['file'])
    data = open(out, 'rb').read()
    t0 = time.time()
    st, hdr, body = req('POST', f"{URL}/storage/v1/object/textbook/{p['file']}", {
        'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/pdf', 'x-upsert': 'true',
    }, data)
    print(f"  upload {p['file']} -> {st} ({time.time()-t0:.1f}s) {body[:120]!r}")
    assert st in (200, 201), f'upload failed {st}: {body[:300]}'

# ---------- 4. verify authenticated download + signed URL ----------
p0 = PARTS[0]
st, hdr, body = req('GET', f"{URL}/storage/v1/object/authenticated/textbook/{p0['file']}", {
    'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Range': 'bytes=0-1023',
})
print('auth range GET:', st, '| content-range:', hdr.get('Content-Range') or hdr.get('content-range'), '| len:', len(body), '| magic:', body[:5])

st, _, body = req('POST', f"{URL}/storage/v1/object/sign/textbook/{p0['file']}", {
    'apikey': KEY, 'Authorization': 'Bearer ' + tok, 'Content-Type': 'application/json',
}, json.dumps({'expiresIn': 3600}).encode())
sj = json.loads(body)
signed = sj.get('signedURL') or sj.get('signedUrl')
print('sign URL resp:', st, '| starts /object/sign:', str(signed).startswith('/object/sign'))
if signed:
    full = URL + '/storage/v1' + signed
    st2, hdr2, b2 = req('GET', full, {'Range': 'bytes=0-1023'})
    print('signed URL range GET (no auth header):', st2, '| len:', len(b2), '| magic:', b2[:5], '| content-range:', hdr2.get('Content-Range') or hdr2.get('content-range'))

# ---------- 5. finalize: reassign owner, drop temp policy, delete temp user ----------
print('finalizing policies & cleanup …')
print(mgmt(f"""
update storage.objects set owner = '{OWNER_UID}'::uuid where bucket_id = 'textbook';
drop policy if exists "gk_textbook_tmp_all" on storage.objects;
delete from auth.users where id = '{tmp_uid}'::uuid;
"""))
print('objects:', mgmt("select name, owner::text, (metadata->>'size')::bigint as size from storage.objects where bucket_id='textbook' order by name;"))
print('policies:', mgmt("select policyname, cmd, roles::text, qual from pg_policies where schemaname='storage' and tablename='objects' and policyname like 'gk_textbook%';"))
print('auth users after cleanup:', mgmt('select id::text as id, email from auth.users;'))

# ---------- 6. write metadata JS for frontend ----------
meta = {'bucket': 'textbook', 'expiresIn': 21600, 'parts': [{'file': p['file'], 'label': p['label'], 'startPage': p['startPage'], 'endPage': p['endPage'], 'chapters': p['chapters'], 'sizeMB': p['sizeMB']} for p in PARTS]}
out_js = os.path.join(BASE, 'data', 'textbook-parts.js')
with open(out_js, 'w', encoding='utf-8', newline='\n') as f:
    f.write('// 云端教材分册元数据（PDF 本体存放在你的私有 Supabase Storage 桶 textbook，不在代码仓库中）\n')
    f.write('window.GK_TEXTBOOK_PARTS = ' + json.dumps(meta, ensure_ascii=False) + ';\n')
print('wrote', out_js)
