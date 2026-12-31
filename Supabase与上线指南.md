# Supabase 云同步与 GitHub Pages 上线指南

新版架构：**Supabase 连接配置只内置在 `data/supabase-config.js`（维护者一次性配置），前台用户界面不再让任何人填 URL / Key / 令牌——普通用户只要用邮箱注册/登录，每个账号的数据就由数据库 RLS 行级安全策略严格互相隔离。**

| 角色 | 需要做什么 |
|---|---|
| **站点维护者（你）** | 一次性：建 Supabase 项目 → 跑一次 `schema.sql` 建表 → 把 Project URL 和 anon public key 填进 `data/supabase-config.js` 并推送 |
| **普通用户（包括手机上、别人）** | 打开网页 → 右上角「☁️ 云同步」→ 输入邮箱密码点「注册新账号」/「登录」即可；看不到、也不需要任何 Supabase 配置项 |

---

## 一、维护者一次性配置（约 3 分钟）

### 1. 创建 Supabase 免费项目
打开 [supabase.com](https://supabase.com/)，用 GitHub 账号登录 → **New project**（Region 建议 Singapore，免费版够个人和多人小范围使用）。

### 2. 建表（只需执行一次，二选一）

**方式 A：SQL Editor 手动点一次（最简单）**
左侧 **SQL Editor → New query**，粘贴 `supabase/schema.sql` 全部内容 → 点 **Run**（脚本幂等，可重复执行不会清空已有数据；末尾含 `notify pgrst, 'reload schema';` 立即刷新接口缓存）。

**方式 B：维护者命令行一键建表（用个人访问令牌）**
在 [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) 点 **Generate new token** 得到 `sbp_...`，然后在 PowerShell 运行：

```powershell
python "D:\VibeCoding\Claude\高项备考打卡网站\tools\bootstrap_db.py" https://你的项目编号.supabase.co sbp_你的令牌
```

（令牌只在内存使用、不写入任何文件，用完可随时撤销。本机本地版 `server.py` 也保留了同功能接口 `POST /api/supabase-bootstrap`，仅供维护者本机使用。）

> 建表只需一次、整个项目共用。新用户注册登录后不会、也无需再建表。

### 3. 配置存放：只在运行环境，绝不进入代码仓库

`data/supabase-config.js` 在 git 仓库里永远保持空占位符，**任何密钥都不提交**。配置按运行环境注入：

**本地版（`server.py`）**：把配置放在仓库外的运行时文件 **`C:\Users\vei\.gaoxiang-study\secrets.json`**：

```json
{
  "url": "https://xxxxxxxx.supabase.co",
  "anonKey": "你的 anon public key",
  "pat": "sbp_... 个人访问令牌（仅用于一次性建表，可不留）"
}
```

也可以用环境变量 `GK_SUPABASE_URL` / `GK_SUPABASE_ANON_KEY` / `GK_SUPABASE_PAT`（优先级更高）。`server.py` 通过 `GET /api/runtime-config` 只把公开的 `url` + `anonKey` 注入给页面；`pat` 绝不返回给前端，只在本机 `POST /api/supabase-bootstrap` 建表时内部使用。

**线上 GitHub Pages**：由 `.github/workflows/deploy-pages.yml` 在部署运行时从 **GitHub Actions Secrets** 注入到构建产物：
1. 打开仓库 Settings → **Secrets and variables → Actions** → New repository secret，添加 `SUPABASE_URL` 和 `SUPABASE_ANON_KEY`（只加这两个，**不要**加 PAT）；
2. 打开 Settings → **Pages → Build and deployment → Source**，选择 **GitHub Actions**；
3. push 后 Actions 会在构建产物 `_site/data/supabase-config.js` 中写入配置并发布，仓库里只有 `${{ secrets.SUPABASE_URL }}` 这类引用。

`anon public key` 是设计为公开的客户端密钥（不是 `service_role`）：静态网页访问者浏览器端本来就必须拿到它才能调用 Supabase REST，所以它会出现在部署产物/网络请求里；但**不出现在 git 代码仓库里**，真正的访问控制由 RLS 保证。

### 4. 邮箱注册设置（建议）
Supabase **Authentication → Sign In / Providers → Email**：
- 建议**关闭 `Confirm email`**：注册后立刻就能登录同步（个人工具最省心；不关的话用户需要先去邮箱点确认链接）。
- 我们使用的是「邮箱 + 密码」直接登录接口，不依赖邮件跳转回调。

### 5. 验证
打开网站 → 右上角「☁️ 云同步」→ 注册一个测试邮箱 → 打卡几条 → 换手机打开 `https://veilingm.github.io/gaoxiang-study/` 用同一账号登录确认能看到。再用第二个邮箱注册一个新账号，应只能看到自己的空记录（RLS 隔离验证）。

---

## 二、多用户数据隔离是怎么保证的？

- 每个邮箱注册用户由 Supabase Auth 分配唯一 `auth.users.id`（UUID）。
- 两张表 `day_records` 和 `user_meta` 都有 `user_id` 列，主键包含 `user_id`。
- 两张表都开启了 **行级安全（RLS）**，且撤销了未登录 `anon` 角色的全部权限：
  - `SELECT / INSERT / UPDATE / DELETE` 策略全部要求 `auth.uid() = user_id`；
  - 任何登录用户（哪怕知道别人的 user_id）在接口层面也只能读写**自己**的行；
  - 未登录访客连表都不能读。
- 详见 `supabase/schema.sql`。

## 三、同步规则

- 本地 `localStorage` 实时读写，断网也能打卡；联网且已登录时改动约 2 秒后自动上传。
- 每次打开网页（已登录状态）会自动做一次双向合并：只有一边有的记录直接互相同步，两边都有时取更新时间较新的一份，旧数据勾选项取并集，尽量避免丢失。
- 顶栏 `☁️ 已同步 HH:mm` 绿色表示最近一次上传成功；`⚠️ 同步异常` 可点开看具体报错（例如表还没建会提示联系维护者运行 `schema.sql`）。

## 四、GitHub Pages 发布 / 更新

- 首次部署已完成：仓库 [veilingm/gaoxiang-study](https://github.com/veilingm/gaoxiang-study)，线上地址 **https://veilingm.github.io/gaoxiang-study/**（公开仓库 + `main` 分支根目录由 GitHub Pages 提供静态托管）。
- 本地改动后更新线上：

```powershell
git -C "D:\VibeCoding\Claude\高项备考打卡网站" push
```

推送后约 1 分钟线上自动更新。**155 MB 的教材 PDF 不会上传到公开仓库**（超 GitHub 单文件 100MB 限制且涉版权），只有本机 `server.py` 提供网页内嵌阅读；教材页码进度会同步到云端。

### 兼容性说明
如果某台电脑浏览器里还留有旧版本手动保存的 Supabase 连接参数（`localStorage.gk_supabase_cfg_v1`），新版 `supabase.js` 仍会回退读取它（内置配置优先），确保老浏览器不断档；新访问者则完全使用内置配置。

---

## �塢�ƶ˽̲ķֲᣨ˽�д洢Ͱ������/�ֻ�Ҳ����Ƕ���̲ģ�

155 MB �ġ���Ϣϵͳ��Ŀ����ʦ�̳̣���4�棩��PDF **���Ž������� GitHub �ֿ�**��������Ȩ������ֿ����ͣ������ǣ�

1. ���½ڱ߽��� 4 ���ֲᣨ�� < 50 MB��Supabase ��Ѱ浥�ļ����ޣ���

   | �ֲ� | PDF ҳ��Χ | ���� | ��С |
   |---|---|---|---|
   | �� 1 �� | 1�C197 | ���� ~ ��5�� | 34.4 MB |
   | �� 2 �� | 198�C394 | ��6�� ~ ��12�� | 34.6 MB |
   | �� 3 �� | 395�C569 | ��13�� ~ ��18�� | 29.4 MB |
   | �� 4 �� | 570�C752 | ��19�� ~ ��24�� | 31.5 MB |

2. ����� **˽�� Supabase Storage Ͱ `textbook`**��`public=false`����`storage.objects` �� RLS ���� `gk_textbook_owner_select` ����**ֻ������˺ţ�owner uid����¼��ɶ�**�������ˣ����������޷����ʻ���Ŀ¼��
3. ��ҳ���̲�PDF�Ķ���ҳ���Զ��ж����л�����
   - **��������ģʽ**�������ݷ�ʽ / `һ��������վ.bat`����ֱ���ñ������� PDF�����������������¼��
   - **���Ͼ�̬ģʽ��GitHub Pages / �ֻ���**����¼��ͬ����ǰ������ĵ�¼�Ự�� Supabase ����ÿ�� 6 Сʱ��Ч��**��ʱǩ������**�Ž���Ƕ�Ķ������� 24 ����ǩ�Զ���λ����Ӧ�ֲ�Ķ�Ӧҳ���Ķ�ҳ����ȼ���ͬ�����ƶˣ�δ��¼ʱ��ʾ��¼������
4. ά���߹��ߣ�`tools/upload_textbook_parts.py`����� PDF �� ��Ͱ�� RLS �� ��ʱ�˺��ϴ� �� �ս�Ȩ�� �� ���� `data/textbook-parts.js` Ԫ���ݣ���ȫ�����ô����л��� `~/.gaoxiang-study/secrets.json` ��ȡ���ֿ���ֻ�зֲ�ҳ��Ԫ���ݡ����� PDF ���塣
