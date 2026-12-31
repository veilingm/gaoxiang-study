import sys, os, json, re, urllib.request
sys.path.insert(0, r'D:\VibeCoding\Claude\高项备考打卡网站\tools\_vendor')
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
import pymupdf

PDF_PATH = r'D:\VibeCoding\Claude\软考高项-信息系统项目管理师\02_考纲与教材\4625 软考高级信息系统项目管理师教程（第4版）.pdf'
doc = pymupdf.open(PDF_PATH)

expected = [
    (1, '信息化发展', '信息化发展'),
    (2, '信息技术发展', '信息技术'),
    (3, '信息系统治理', '治理'),
    (4, '信息系统管理', '信息系统管理'),
    (5, '信息系统工程', '工程'),
    (6, '项目管理概论', '概论'),
    (7, '项目立项管理', '立项'),
    (8, '项目整合管理', '整合'),
    (9, '项目范围管理', '范围'),
    (10, '项目进度管理', '进度'),
    (11, '项目成本管理', '成本'),
    (12, '项目质量管理', '质量'),
    (13, '项目资源管理', '资源'),
    (14, '项目沟通管理', '沟通'),
    (15, '项目风险管理', '风险'),
    (16, '项目采购管理', '采购'),
    (17, '项目干系人管理', '干系人'),
    (18, '项目绩效域', '绩效域'),
    (19, '配置与变更管理', '配置'),
    (20, '高级项目管理', '高级项目管理'),
    (21, '项目管理科学基础', '科学基础'),
    (22, '组织通用治理', '组织通用治理'),
    (23, '组织通用管理', '组织通用管理'),
    (24, '法律法规与标准规范', '法律法规'),
]

# pre-extract first 80 chars of every page (skip TOC pages 1..14)
heads = {}
for i in range(15, doc.page_count):
    t = doc[i].get_text().strip().replace('\n', '').replace(' ', '')
    heads[i + 1] = t[:50]

results = []
cursor = 15
for num, title, kw in expected:
    found = None
    for p in range(max(cursor, 15), doc.page_count + 1):
        h = heads.get(p, '')
        # chapter opener page usually starts with 第X章...
        m = re.match(r'^[\|I:：·.\s]*第\s*' + str(num) + r'\s*[章草](.*)', h)
        if m and kw[:2] in m.group(1)[:20]:
            found = p
            break
    # fallback: anywhere in first 40 chars after cursor
    if found is None:
        for p in range(max(cursor, 15), doc.page_count + 1):
            h = heads.get(p, '')
            m = re.search(r'第' + str(num) + r'[章草][^。]{0,25}', h[:40])
            if m and kw[:2] in m.group(0) and ('1.' + str(num) in h[:60] or '概述' in h[:50] or len(h) < 48 or kw[:2] == h[4:6] or re.search(r'第' + str(num) + r'[章草]' + re.escape(title[:4]), h)):
                found = p
                break
    # second fallback with looser regex on start
    if found is None:
        for p in range(max(cursor, 15), doc.page_count + 1):
            h = heads.get(p, '')
            if re.search(r'第\s*' + str(num) + r'\s*[章草]', h[:12]) and kw[:2] in h[:35]:
                found = p
                break
    if found:
        cursor = found + 5
        # check printed page number at top or bottom of page for offset sanity
        txt = doc[found - 1].get_text().strip().replace('\n', ' ')
        mnum = re.search(r'(?:^|\s)(\d{1,3})(?:\s|$)', txt[:12])
        results.append({'no': num, 'title': title, 'pdfPage': found, 'snippet': txt[:45]})
    else:
        results.append({'no': num, 'title': title, 'pdfPage': None, 'snippet': 'NOT FOUND'})

for r in results:
    print(r['no'], r['title'], '-> PDF page', r['pdfPage'], '|', r['snippet'][:35])

out_js = os.path.join(r'D:\VibeCoding\Claude\高项备考打卡网站\data', 'textbook-data.js')
chapters_json = [{'no': r['no'], 'title': r['title'], 'pdfPage': r['pdfPage']} for r in results]
pdf_info = {
    'fileName': '4625 软考高级信息系统项目管理师教程（第4版）.pdf',
    'totalPages': doc.page_count,
    'chapters': chapters_json
}
with open(out_js, 'w', encoding='utf-8') as f:
    f.write('// 本地教材 PDF 信息（页码书签由本地脚本从 PDF 提取，不含 PDF 文件本体）\n')
    f.write('window.GK_DATA = window.GK_DATA || {};\n')
    f.write('window.GK_DATA.textbook = ' + json.dumps(pdf_info, ensure_ascii=False) + ';\n')
print('wrote', out_js)

# Also check GitHub user info without printing token
import subprocess
p = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n', text=True, capture_output=True, env=dict(os.environ, GIT_TERMINAL_PROMPT='0', GCM_INTERACTIVE='never'))
creds = dict(line.split('=', 1) for line in p.stdout.splitlines() if '=' in line)
tok = creds.get('password', '')
if tok:
    req = urllib.request.Request('https://api.github.com/user', headers={'Authorization': 'token ' + tok, 'User-Agent': 'gaoxiang-deploy'})
    with urllib.request.urlopen(req, timeout=15) as r:
        u = json.loads(r.read().decode())
        print('GH login:', u.get('login'), 'plan:', (u.get('plan') or {}).get('name'), 'scopes:', r.headers.get('X-OAuth-Scopes'))
