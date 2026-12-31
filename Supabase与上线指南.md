# Supabase 云同步与 GitHub Pages 上线指南

这套网站支持两种运行形态，共用同一套代码和 Supabase 云端数据：

| 形态 | 打开地址 | 能做什么 |
|---|---|---|
| **电脑本机版**（推荐每天主力用） | `http://127.0.0.1:8899/`（双击桌面「高项每日打卡」快捷方式自动无黑窗口启动） | 全部功能：**网页内直接内嵌读你的教材 PDF（24 章书签跳页）**、笔记自测、打卡、云同步 |
| **线上静态版**（GitHub Pages，手机/别的电脑访问） | `https://veilingm.github.io/gaoxiang-study/`（建仓推送后生效） | 查看计划、打卡、日历、速记资料、24 章笔记、教材阅读页码进度记录（与云端同步）；不内嵌 155MB 的 PDF 本体 |

> 教材 PDF 说明：你的 `4625 软考高级信息系统项目管理师教程（第4版）.pdf` 有 155 MB，超过 GitHub 单文件 100 MB 上限且有版权，**不会也不应上传到公开 GitHub 仓库**。本地版由 `server.py` 直接从本机磁盘流式读取它；阅读页码进度存在数据库里，所以线上手机网页上也能看到你读到第几页了。

---

## 第一步：在 Supabase 建免费项目（约 2 分钟）

1. 打开 [supabase.com](https://supabase.com/)，用 GitHub 账号（`veilingm`）一键登录即可，不用绑卡。
2. 点 **New project**：
   - Name：随便填，比如 `gaoxiang`
   - Database Password：点 Generate 生成一个数据库密码（**保存到密码管理器即可，代码里用不到它**）
   - Region：选 `Singapore`（国内访问延迟较低）
   - Plan：Free（免费版个人用绰绰有余）
3. 等约 1 分钟项目状态变成 `Active / Healthy`。

## 第二步：执行一键建表 SQL（开启 RLS 行级安全）

1. 在 Supabase 左侧菜单点 **SQL Editor** → **New query**。
2. 打开本目录下的 `supabase/schema.sql` 文件，**复制全部内容粘贴进去**，点右下角 **Run**。
3. 看到 `Success. No rows returned` 就成功了。可以点左侧 **Table Editor** 确认出现了 `day_records` 和 `user_meta` 两张表。
   - 这两张表都已开启 **RLS（Row Level Security）**，并收回了匿名用户（`anon`）的全部权限，只允许 `authenticated`（登录用户）读写 **`auth.uid() = user_id` 自己的行**。
   - 即使你的网页和 `anon public key` 是公开的，陌生人也无法读取或篡改你的打卡记录（他们自己注册登录后只能读写他们自己的空表）。

## 第三步：设置邮箱登录（建议关闭强制邮箱确认，注册即登录）

1. 左侧菜单点 **Authentication** → **Sign In / Providers**（部分版本在 `Providers` → `Email`）。
2. 确认 **Email** 提供商为开启状态。
3. **建议把 `Confirm email`（确认邮箱）关掉**，保存。这样你在网站里注册账号后立即就能登录使用；如果开着，注册后需要去邮箱点一次确认链接才能登录（新注册项目默认免费 SMTP 每天邮件数量有限，个人用关掉最省心）。

## 第四步：把 Supabase 参数填进网站（二选一）

### 方式 A（最省事，不用改代码，推荐先用这个）：在网页里填

1. 打开网站，点右上角 **`☁️ 云同步未配置`** 按钮（或「⚙️ 设置」→「☁️ Supabase 云同步设置」）。
2. 在弹窗里填入：
   - **Supabase Project URL**：在 Supabase 左侧底部 **Project Settings → Data API**（或旧版 API）页面里找 `Project URL`，形如 `https://abcdefghijklm.supabase.co`。
   - **anon public key**：同一页面里的 `anon` `public` 密钥（以 `eyJ...` 开头的新格式 JWT 或 `sb_publishable_...` 都可；**千万不要填 `service_role` 密钥！** service_role 会绕过 RLS，只能保密放服务端）。
3. 点 **保存连接配置** → 填你的**邮箱 + 密码（至少 6 位）** → 点 **注册新账号**（第一次用）→ 之后在手机上或网页版用**同一个邮箱密码**点 **登录**。

### 方式 B（预填到静态配置，GitHub Pages 上打开免填 URL/Key）：改配置文件

编辑 `data/supabase-config.js`：

```js
window.GK_SUPABASE_DEFAULT = {
  url: 'https://你的项目编号.supabase.co',
  anonKey: '你的anon_public_key'
};
```

填好后提交推送到 GitHub，所有打开线上网页的设备都会自动带上连接参数，只需点「登录」即可。

> 网页内手动填的参数保存在浏览器 `localStorage` 里，优先级高于 `supabase-config.js`，两边都能用。

## 第五步（可选但推荐）：配置 Auth 回调网址

虽然我们用的是「邮箱+密码」直接登录接口（不跳转网页，不用回调也能用），如果以后想用邮箱魔法链接登录，可以在 Supabase **Authentication → URL Configuration** 里把：

- `Site URL` 设为 `https://veilingm.github.io/gaoxiang-study/`
- `Redirect URLs` 加上 `https://veilingm.github.io/gaoxiang-study/` 和 `http://127.0.0.1:8899/`

---

## 同步规则说明（避免误删数据）

- 本地 `localStorage` 始终是实时可读写的底稿，断网也能正常打卡；联网且已登录时，改动会在 **约 2 秒后自动上传到 Supabase**。
- 每次打开网页（已登录状态）会自动做一次**双向合并**：某一天如果只有本机有就上传，只有云端有就下载；两边都有时取 **`updatedAt` 更新时间较新**的那份；时间戳缺失的老数据则合并已勾选的任务项取并集，尽量不丢任何打卡记录。
- 顶栏 `☁️ 已同步 HH:mm` 变绿表示最近一次上传成功；如果显示 `⚠️ 同步异常`，点一下按钮看具体报错（例如 URL/Key 填错、SQL 没执行成功报 `relation "day_records" does not exist` 等）。

---

## 发布/更新 GitHub Pages（在你批准后执行）

已准备好的发布脚本位于 `tools/deploy_github.py`（只做这些事：在 `veilingm` 名下创建公开仓库 `gaoxiang-study` → 只推送网页与静态数据文件，**自动校验仓库里没有 PDF、没有 `_vendor` 大包** → 开启 `main` 分支根目录 GitHub Pages）。

- 你批准执行后，或你自己在 PowerShell 里运行下面命令，就能一键发布：

```powershell
python "D:\VibeCoding\Claude\高项备考打卡网站\tools\deploy_github.py"
```

- 以后本地改了网站代码，想同步更新线上版，运行：

```powershell
cd "D:\VibeCoding\Claude\高项备考打卡网站"
git add .
git commit -m "更新网站"
git push
```

GitHub Pages 在推送后约 1 分钟内自动更新 `https://veilingm.github.io/gaoxiang-study/`。

> 注意：你的 GitHub 账号目前是免费版（Free），免费版开启 GitHub Pages 要求仓库为 **Public（公开）**。仓库公开只意味着别人能看到这套网页代码和公开笔记，**看不到你的打卡、心得与阅读进度**（它们都在 Supabase 里由 RLS 隔离）。
