-- =========================================================================
-- 88张历史照片与一封信全面迁移至 Supabase 数据库与存储桶 SQL 脚本
-- 使用方法：登录 Supabase 控制台 -> 进入 SQL Editor -> 粘贴本脚本全部内容 -> 点击 Run
-- =========================================================================

-- 1. 确保 story_gallery_photos 表包含 thumb_path 缩略图路径字段，用于极速加载小图
alter table public.story_gallery_photos add column if not exists thumb_path text;

-- 2. 授权 authenticated 角色读取和写入 thumb_path 字段
grant select, insert, update, delete on public.story_gallery_photos to authenticated;
grant select (folder, title, hidden, author, memory_date, body) on public.story_gallery_entries to authenticated;

-- 3. 早期 29 段历史回忆的私密标题种子已从公开仓库抽离至本机 work/private/seed-29-entries.sql
--    （work/ 已加入 .gitignore，避免公开仓库明文暴露历史回忆日期与私密标题；线上数据早已写入，无需重复执行）

-- 4. 确保《小作文》（初始那一封信）的占位行存在
--    正文不进入仓库：do nothing 保证不会覆盖线上已有内容；
--    正文由 work/sync-private-letter.mjs 从 work/private/letter.txt 读入后写入。
insert into public.story_letters (id, sender, date, title, body, is_original)
values (
  '00000000-0000-0000-0000-000000000001',
  '大大布',
  '2026-08-19',
  '小作文',
  '',
  true
)
on conflict (id) do nothing;

-- 5. 确保 storage 桶策略允许成员上传、更新与管理 legacy 历史照片目录
drop policy if exists "Story members upload gallery files" on storage.objects;
create policy "Story members upload gallery files"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'story-gallery'
  and public.is_story_member()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Story members update gallery files" on storage.objects;
create policy "Story members update gallery files"
on storage.objects for update to authenticated
using (
  bucket_id = 'story-gallery'
  and public.is_story_member()
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'story-gallery'
  and public.is_story_member()
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Story members delete gallery files" on storage.objects;
create policy "Story members delete gallery files"
on storage.objects for delete to authenticated
using (
  bucket_id = 'story-gallery'
  and public.is_story_member()
);

