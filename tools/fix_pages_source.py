# -*- coding: utf-8 -*-
"""检查并修复 GitHub Pages 部署配置：
1. 读取 git 凭据（凭据管理器）调用 GitHub API（不打印令牌）
2. 检查仓库 Actions secrets 是否包含 SUPABASE_URL / SUPABASE_ANON_KEY
3. 若 Pages build_type 不是 workflow，则切换为 GitHub Actions
4. 触发 deploy-pages.yml 工作流并等待完成
5. 验证线上 https://veilingm.github.io/gaoxiang-study/data/supabase-config.js 已注入配置
"""
import json, os, subprocess, sys, time, urllib.request, urllib.error

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
OWNER, REPO = 'veilingm', 'gaoxiang-study'
BASE = 'https://api.github.com'

env = dict(os.environ, GIT_TERMINAL_PROMPT='0', GCM_INTERACTIVE='never')
p = subprocess.run(['git', 'credential', 'fill'], input='protocol=https\nhost=github.com\n\n', text=True, capture_output=True, env=env)
creds = dict(line.split('=', 1) for line in p.stdout.splitlines() if '=' in line)
tok = creds.get('password', '')
if not tok:
    print('NO_GIT_TOKEN: 未找到本机 git GitHub 凭据，请改在仓库网页设置操作')
    sys.exit(3)
print('token available (user:', creds.get('username'), ', len', len(tok), ')')


def gh(method, path, body=None):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={
        'Authorization': 'token ' + tok,
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'gk-pages-fix',
        'X-GitHub-Api-Version': '2022-11-28',
    })
    if data is not None:
        req.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(req, timeout=25) as r:
            txt = r.read().decode('utf-8')
            return r.status, (json.loads(txt) if txt else {})
    except urllib.error.HTTPError as e:
        return e.code, {'error': e.read().decode('utf-8', 'replace')[:300]}


# 1. secrets names
st, sec = gh('GET', f'/repos/{OWNER}/{REPO}/actions/secrets')
names = [s.get('name') for s in (sec.get('secrets') or [])] if st == 200 else []
print('secrets API:', st, '| names:', names)
print('  SUPABASE_URL present:', 'SUPABASE_URL' in names, '| SUPABASE_ANON_KEY present:', 'SUPABASE_ANON_KEY' in names)

# 2. pages config
st, pg = gh('GET', f'/repos/{OWNER}/{REPO}/pages')
print('pages GET:', st, '| build_type:', pg.get('build_type'), '| status:', pg.get('status'), '| source:', pg.get('source'))
if st == 200 and pg.get('build_type') != 'workflow':
    st2, r2 = gh('PUT', f'/repos/{OWNER}/{REPO}/pages', {'build_type': 'workflow'})
    print('pages PUT build_type=workflow ->', st2, str(r2)[:200])
elif st != 200:
    # try create/update as workflow build type
    st2, r2 = gh('POST', f'/repos/{OWNER}/{REPO}/pages', {'build_type': 'workflow'})
    print('pages POST build_type=workflow ->', st2, str(r2)[:200])

st, pg2 = gh('GET', f'/repos/{OWNER}/{REPO}/pages')
print('pages GET(after):', st, '| build_type:', pg2.get('build_type'), '| source:', pg2.get('source'))

# 3. trigger workflow dispatch
st, r = gh('POST', f'/repos/{OWNER}/{REPO}/actions/workflows/deploy-pages.yml/dispatches', {'ref': 'main'})
print('dispatch workflow ->', st, str(r)[:120] if st != 204 else '(204 no content = ok)')

# 4. wait for latest run of Deploy workflow
run_id = None
for i in range(10):
    time.sleep(6)
    st, runs = gh('GET', f'/repos/{OWNER}/{REPO}/actions/workflows/deploy-pages.yml/runs?per_page=3')
    if st == 200 and runs.get('workflow_runs'):
        r0 = runs['workflow_runs'][0]
        run_id = r0['id']
        print(f'  run #{i+1}: id={run_id} status={r0.get("status")} conclusion={r0.get("conclusion")} created={r0.get("created_at")}')
        if r0.get('status') == 'completed':
            break
    else:
        print('  runs check:', st, str(runs)[:150])

# 5. verify deployed artifact
ok_live = False
for i in range(12):
    time.sleep(8)
    try:
        req = urllib.request.Request('https://veilingm.github.io/gaoxiang-study/data/supabase-config.js?t=' + str(int(time.time())), headers={'User-Agent': 'gk-check', 'Cache-Control': 'no-cache'})
        with urllib.request.urlopen(req, timeout=20) as r:
            txt = r.read().decode('utf-8', 'replace')
        if 'uiqbhoosnktwnydklwjq.supabase.co' in txt:
            ok_live = True
            print(f'LIVE VERIFIED after {(i+1)*8}s: injected config found (url + key present:', ('sb_publishable_' in txt), ')')
            break
        else:
            print(f'  live check {i+1}: still placeholder/injected-empty, retrying…', '| has injected comment:', 'injected at deploy time' in txt)
    except Exception as e:
        print('  live fetch err:', e)

print('RESULT ok_live =', ok_live)
