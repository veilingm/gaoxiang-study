# -*- coding: utf-8 -*-
"""Deploy static site to GitHub Pages using standard git credential manager (no programmatic vault reads)."""
import os, sys, json, time, subprocess, urllib.request, urllib.error

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
BASE = r'D:\VibeCoding\Claude\高项备考打卡网站'
REPO_NAME = 'gaoxiang-study'
OWNER = os.environ.get('GK_GH_OWNER', 'veilingm')
SITE_URL = f'https://{OWNER}.github.io/{REPO_NAME}/'
REPO_URL = f'https://github.com/{OWNER}/{REPO_NAME}'

env = dict(os.environ)

def run_git(args):
    cmd = ['git', '-C', BASE, '-c', 'core.quotepath=false'] + args
    r = subprocess.run(cmd, capture_output=True, env=env)
    err = (r.stderr or b'').decode('utf-8', 'replace')
    out = (r.stdout or b'').decode('utf-8', 'replace')
    return r.returncode, out.strip(), err.strip()

# 1. ensure git repo & remote
rc, _, _ = run_git(['rev-parse', '--git-dir'])
if rc != 0:
    run_git(['init', '-b', 'main'])
run_git(['checkout', '-B', 'main'])
run_git(['remote', 'remove', 'origin'])
run_git(['remote', 'add', 'origin', f'{REPO_URL}.git'])

# 2. stage & safety check
rc, _, err = run_git(['add', '.'])
assert rc == 0, f'git add failed: {err}'
rc, files_txt, _ = run_git(['ls-files'])
tracked = files_txt.splitlines()
bad = [f for f in tracked if f.lower().endswith('.pdf') or '_vendor' in f or f.endswith('.pyc')]
assert not bad, f'Forbidden files in git: {bad}'
big = [(f, os.path.getsize(os.path.join(BASE, f))) for f in tracked if os.path.getsize(os.path.join(BASE, f)) > 5 * 1048576]
assert not big, f'Large files (>5MB): {big}'
print('Checked files:', len(tracked), '(no PDFs, no vendor, max < 5MB)')

rcs, st_out, _ = run_git(['status', '--porcelain'])
if st_out.strip():
    msg = '更新高项打卡网站\n\nCo-Authored-By: Claude Fable 5 <noreply@anthropic.com>'
    rc_c, out_c, err_c = run_git(['-c', 'user.name=veilingm', '-c', 'user.email=945177795@qq.com', 'commit', '-m', msg])
    assert rc_c == 0, f'commit failed: {err_c}'
    print('Committed latest changes')
else:
    print('Working tree clean (local commits ready)')

# 3. push with standard git credential manager
rc, out, err = run_git(['push', '-u', 'origin', 'main'])
print('Push rc:', rc)
if out:
    print('Push stdout:', out[-300:])
if rc != 0:
    print('Push failed:\n' + err[-800:])
    print('\n请在 PowerShell 手动运行 git push 或在 GitHub Desktop 中推送，以便弹出浏览器登录 GitHub：')
    print(f'cd "{BASE}" ; git push -u origin main')
    sys.exit(1)
print('Push succeeded -> ' + REPO_URL)

# 4. enable GitHub Pages via GITHUB_TOKEN env if provided; otherwise give exact manual steps
pages_enabled = False
gh_token = os.environ.get('GITHUB_TOKEN', '').strip()
if gh_token:
    def gh(method, path, body=None):
        data = json.dumps(body).encode('utf-8') if body is not None else None
        req = urllib.request.Request('https://api.github.com' + path, data=data, method=method, headers={
            'Authorization': 'Bearer ' + gh_token, 'Accept': 'application/vnd.github+json', 'User-Agent': 'gk-deploy'
        })
        if data:
            req.add_header('Content-Type', 'application/json')
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                t = r.read().decode('utf-8')
                return r.status, json.loads(t) if t else {}
        except urllib.error.HTTPError as e:
            return e.code, {'error': e.read().decode('utf-8', 'replace')[:300]}

    st, pages = gh('GET', f'/repos/{OWNER}/{REPO_NAME}/pages')
    if st == 404:
        st, pages = gh('POST', f'/repos/{OWNER}/{REPO_NAME}/pages', {'source': {'branch': 'main', 'path': '/'}})
        print('Create Pages:', st)
    else:
        print('Pages already exists:', st)
    if st in (200, 201):
        pages_enabled = True
        for i in range(8):
            time.sleep(12)
            _, pg = gh('GET', f'/repos/{OWNER}/{REPO_NAME}/pages')
            if pg.get('status') == 'built':
                print('Pages built!')
                break

print('RESULT_SITE_URL=' + SITE_URL)
print('RESULT_REPO_URL=' + REPO_URL)
if not pages_enabled:
    print('PAGES_MANUAL_STEP=open ' + REPO_URL + '/settings/pages -> Build and deployment -> Source: Deploy from a branch -> Branch: main / (root) -> Save')
