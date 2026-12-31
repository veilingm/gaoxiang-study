-- ============================================================
-- 高项备考打卡网站 · Supabase 一键建表与行级安全（RLS）脚本
-- 使用方法：Supabase 控制台 → 左侧 SQL Editor → New query → 粘贴本文件全部内容 → Run
-- 可重复执行（幂等），不会删除你已有的打卡数据。
-- ============================================================

-- 1. 每日打卡与任务状态表（每个用户每天一行）
create table if not exists public.day_records (
  user_id uuid not null references auth.users(id) on delete cascade,
  day_date text not null,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, day_date)
);

-- 2. 用户级元数据表（已读章节、考试日期等设置、教材PDF阅读页码进度）
create table if not exists public.user_meta (
  user_id uuid primary key references auth.users(id) on delete cascade,
  notes_read jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  pdf_progress jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 自动维护 updated_at
create or replace function public.gk_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_day_records_touch on public.day_records;
create trigger trg_day_records_touch before update on public.day_records
  for each row execute function public.gk_touch_updated_at();

drop trigger if exists trg_user_meta_touch on public.user_meta;
create trigger trg_user_meta_touch before update on public.user_meta
  for each row execute function public.gk_touch_updated_at();

-- 3. 开启行级安全（RLS）——这是公开网页下保护你数据的关键！
alter table public.day_records enable row level security;
alter table public.user_meta enable row level security;

-- 收回匿名未登录用户的访问（只允许 authenticated 登录用户访问自己的行）
revoke all on public.day_records from anon;
revoke all on public.user_meta from anon;
grant select, insert, update, delete on public.day_records to authenticated;
grant select, insert, update, delete on public.user_meta to authenticated;

-- day_records 策略：只能读写自己的数据
drop policy if exists "gk_day_select_own" on public.day_records;
create policy "gk_day_select_own" on public.day_records for select to authenticated using (auth.uid() = user_id);
drop policy if exists "gk_day_insert_own" on public.day_records;
create policy "gk_day_insert_own" on public.day_records for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "gk_day_update_own" on public.day_records;
create policy "gk_day_update_own" on public.day_records for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "gk_day_delete_own" on public.day_records;
create policy "gk_day_delete_own" on public.day_records for delete to authenticated using (auth.uid() = user_id);

-- user_meta 策略：只能读写自己的数据
drop policy if exists "gk_meta_select_own" on public.user_meta;
create policy "gk_meta_select_own" on public.user_meta for select to authenticated using (auth.uid() = user_id);
drop policy if exists "gk_meta_insert_own" on public.user_meta;
create policy "gk_meta_insert_own" on public.user_meta for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "gk_meta_update_own" on public.user_meta;
create policy "gk_meta_update_own" on public.user_meta for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "gk_meta_delete_own" on public.user_meta;
create policy "gk_meta_delete_own" on public.user_meta for delete to authenticated using (auth.uid() = user_id);

-- 完成！可以在 Table Editor 里看到这两张表，且每行都有 user_id。

-- Reload PostgREST schema cache so new tables are found immediately
notify pgrst, 'reload schema';
