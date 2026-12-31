// 站点内置的 Supabase 连接配置（只有站点维护者需要改这里；普通用户打开网页后只需邮箱注册/登录）。
//
// 一次性配置步骤（约 2 分钟）：
//   1. 到 https://supabase.com/dashboard 创建项目；
//   2. 左侧 SQL Editor → 粘贴并运行一次 supabase/schema.sql（建表 + 开启 RLS 行级安全）；
//   3. 到 Project Settings → Data API 复制 Project URL 和 anon public key 填到下面两项；
//      提交推送后，所有访问者打开网页点「☁️ 云同步」即可用邮箱注册/登录，各自数据由 RLS 严格隔离：
//      每个用户只能读写 auth.uid() = user_id 的自己的记录。
//
// 安全说明：anon public key 是设计为公开的客户端密钥（不是 service_role，绝不能填 service_role）；
// 真正的数据隔离由数据库行级安全策略（RLS）保证。
window.GK_SUPABASE_DEFAULT = {
  url: '',
  anonKey: ''
};
