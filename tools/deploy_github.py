# -*- coding: utf-8 -*-
"""Create GitHub repo (using local credential manager token), push static site, enable GitHub Pages."""
import os, sys, json, time, subprocess, urllib.request, urllib.error

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
BASE = r'D:\VibeCoding\Claude\高项备考打卡网站'
REPO_NAME = 'gaoxiang-study'

env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GCM_INTERACTIVE='never')
p = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n', text=True, capture_output=True, env=env)
creds = dict(line.split('=', 1) for line in p.stdout.splitlines() if '=' in line)
tok = creds.get('password', '')
assert tok, '未找到本机 GitHub token'

def gh(method, path, body=None):
    url = path if path.startswith('http') else 'https://api.github.com' + path
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        'Authorization': 'token ' + tok,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'gaoxiang-deploy'
    })
    if data:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            txt = r.read().decode('utf-8')
            return r.status, json.loads(txt) if txt else {}
    except urllib.error.HTTPError as e:
        txt = e.read().decode('utf-8', 'replace')
        return e.code, {'error': txt[:300]}

st, user = gh('GET', '/user')
assert st == 200, f'GitHub user check failed: {st}'
owner = user['login']
print('Authenticated as:', owner)

st, _ = gh('GET', f'/repos/{owner}/{REPO_NAME}')
if st == 404:
    st, repo = gh('POST', '/user/repos', {
        'name': REPO_NAME,
        'private': False,
        'description': '软考高级 信息系统项目管理师 · 每日计划与打卡网站（第4版教材，Supabase 云同步）',
        'homepage': f'https://{owner}.github.io/{REPO_NAME}/',
        'auto_init': False
    })
    assert st in (200, 201), f'Create repo failed: {st} {repo}'
    print('Created public repo:', repo['html_url'])
else:
    assert st == 200, f'Repo lookup failed: {st}'
    print('Repo already exists, reusing:', st)

def run_git(args, extra_hdr=False):
    cmd = ['git', '-C', BASE, '-c', 'core.quotepath=false']
    if extra_hdr:
        cmd += ['-c', f'http.https://github.com/.extraHeader=AUTHORIZATION: bearer {tok}']
    cmd += args
    r = subprocess.run(cmd, capture_output=True, env=env)
    err = (r.stderr or b'').decode('utf-8', 'replace').replace(tok, '<REDACTED>')
    out = (r.stdout or b'').decode('utf-8', 'replace').replace(tok, '<REDACTED>')
    return r.returncode, out.strip(), err.strip()

rc, out, err = run_git(['rev-parse', '--git-dir'])
if rc != 0:
    rc, out, err = run_git(['init', '-b', 'main'])
    assert rc == 0, f'git init failed: {err}'
    print('Initialized git repo')
else:
    run_git(['checkout', '-B', 'main'])

run_git(['remote', 'remove', 'origin'])
rc, out, err = run_git(['remote', 'add', 'origin', f'https://github.com/{owner}/{REPO_NAME}.git'])
assert rc == 0, err

rc, out, err = run_git(['add', '.'])
assert rc == 0, err

rc, files_txt, _ = run_git(['ls-files'])
tracked = files_txt.splitlines()
print('Tracked file count:', len(tracked))
bad_files = [f for f in tracked if f.lower().endswith('.pdf') or '_vendor' in f or f.endswith('.pyc')]
assert not bad_files, f'Forbidden files in git: {bad_files}'
# verify no single file > 5MB
big = []
for f in tracked:
    sz = os.path.getsize(os.path.join(BASE, f))
    if sz > 5 * 1048576:
        big.append((f, sz))
assert not big, f'Large files: {big}'
print('File size check OK (no PDFs, no vendor, max < 5MB). Total tracked size KB:', round(sum(os.path.getsize(os.path.join(BASE, f)) for f in tracked) / 1024, 1))

# commit if changes or no commits yet
rc_head, _, _ = run_git(['rev-parse', '--verify', 'HEAD'])
rc_status, st_out, _ = run_git(['status', '--porcelain'])
if st_out.strip():
    msg = 'feat: 高项每日计划与打卡网站（教材PDF本地阅读、Supabase云同步）\n\nCo-Authored-By: Claude Fable 5 <noreply@anthropic.com>'
    rc_c, out_c, err_c = run_git(['-c', 'user.name=veilingm', '-c', 'user.email=945177795@qq.com', 'commit', '-m', msg])
    assert rc_c == 0, f'commit failed: {err_c}\n{out_c}'
    print('Committed changes')
else:
    print('Nothing new to commit' if rc_head else 'commit state check: ' + str(st_out))

rc, out, err = run_git(['push', '-u', 'origin', 'main'], extra_hdr=True)
print('Push rc:', rc)
if rc != 0:
    print('Push stderr:', err[-600:])
    raise SystemExit(1)
print('Push succeeded')

# enable Pages
st, pages = gh('GET', f'/repos/{owner}/{REPO_NAME}/pages')
if st == 404:
    st, pages = gh('POST', f'/repos/{owner}/{REPO_NAME}/pages', {'source': {'branch': 'main', 'path': '/'}})
    print('Enable Pages response:', st, str(pages)[:200])
else:
    print('Pages already configured:', st, pages.get('status'))

site_url = f'https://{owner}.github.io/{REPO_NAME}/'
# poll pages build (bounded up to ~150s)
built = False
for i in range(10):
    time.sleep(12)
    st, pg = gh('GET', f'/repos/{owner}/{REPO_NAME}/pages')
    status = pg.get('status')
    print(f'Pages status [{i+1}]:', st, status)
    if status == 'built':
        built = True
        break

# check HTTP availability
for i in range(6):
    try:
        with urllib.request.urlopen(site_url, timeout=15) as r:
            html = r.read().decode('utf-8', 'replace')
            print('HTTP', r.status, 'contains title:', '高项通关打卡' in html)
            if r.status == 200 and '高项通关打卡' in html:
                break
    except Exception as e:
        print('HTTP probe retry:', i + 1, e)
        time.sleep(10)

print('RESULT_SITE_URL=' + site_url)
print('RESULT_REPO_URL=' + f'https://github.com/{owner}/{REPO_NAME}')
