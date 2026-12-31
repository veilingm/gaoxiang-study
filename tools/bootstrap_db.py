# -*- coding: utf-8 -*-
"""维护者一次性建表脚本：通过 Supabase 官方 Management API 执行 supa/schema.sql。

用法：
    python tools/bootstrap_db.py <项目编号ref或Project URL> <sbp_... 个人访问令牌>

说明：
- 个人访问令牌在 https://supabase.com/dashboard/account/tokens 点 Generate new token 生成，
  只传内存使用、不写入任何文件；用完可在同一页面撤销。
- 表创建一次即可（schema.sql 幂等，可重复执行不会清空已有数据）。
- 脚本结束后你可以用普通浏览器打开网站，用邮箱注册/登录，所有用户数据由 RLS 自动隔离。
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding='utf-8', errors='replace')

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA = os.path.join(BASE, 'supabase', 'schema.sql')


def parse_ref(arg):
    arg = arg.strip()
    m = re.search(r'([a-z0-9]{15,24})\.supabase\.co', arg, re.I)
    if m:
        return m.group(1).lower()
    if re.match(r'^[a-z0-9]{15,24}$', arg, re.I):
        return arg.lower()
    raise SystemExit('无法识别的项目编号/URL：应为 https://xxxx.supabase.co 或 20 位项目 ref')


def main():
    if len(sys.argv) != 3:
        print('用法: python tools/bootstrap_db.py <项目编号ref或Project URL> <sbp_...个人访问令牌>')
        sys.exit(2)
    ref = parse_ref(sys.argv[1])
    pat = sys.argv[2].strip()
    if len(pat) < 20:
        raise SystemExit('令牌格式不对：请粘贴完整的 sbp_... 个人访问令牌')
    sql = open(SCHEMA, encoding='utf-8').read()
    req = urllib.request.Request(
        f'https://api.supabase.com/v1/projects/{ref}/database/query',
        data=json.dumps({'query': sql}).encode('utf-8'),
        method='POST',
        headers={
            'Authorization': 'Bearer ' + pat,
            'Content-Type': 'application/json',
            'User-Agent': 'gaoxiang-maintainer-bootstrap',
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read().decode('utf-8', 'replace')
        print('✅ 建表成功！项目', ref, '已创建 day_records / user_meta 表并启用 RLS。')
        print('返回内容:', body[:300])
    except urllib.error.HTTPError as e:
        raw = e.read().decode('utf-8', 'replace')
        try:
            msg = json.loads(raw).get('message') or raw
        except Exception:
            msg = raw
        raise SystemExit(f'❌ Management API 返回 {e.code}：{msg[:500]}')
    except Exception as e:
        raise SystemExit(f'❌ 请求失败：{e}')


if __name__ == '__main__':
    main()
