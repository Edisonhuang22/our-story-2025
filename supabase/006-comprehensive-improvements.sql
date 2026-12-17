-- =========================================================================
-- 006-comprehensive-improvements.sql
-- 综合升级脚本：私有配置收口、首屏合照私有化、Webhook 鉴权、相册实时同步、
-- 乐观锁与 30 天软删除回收站、照片排序/批注/短视频/原片归档、信箱拆封/慢递/缩略图
-- 幂等：可安全重复执行（保持 folder 单日主键不变）。
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. 非公开 schema private_config（不对 PostgREST Data API 暴露）
-- -------------------------------------------------------------------------
create schema if not exists private_config;
revoke all on schema private_config from public, anon, authenticated;

create table if not exists private_config.story_members (
  email text primary key check (email = lower(email)),
  role text not null unique check (role in ('大大布', '小小二'))
);

create table if not exists private_config.webhook_secrets (
  name text primary key,
  secret text not null check (char_length(secret) >= 32),
  updated_at timestamptz not null default now()
);

create table if not exists private_config.site_assets (
  key text primary key,
  storage_path text,
  data_url text,
  updated_at timestamptz not null default now()
);

revoke all on all tables in schema private_config from public, anon, authenticated;
grant usage on schema private_config to service_role;
grant select, insert, update, delete on all tables in schema private_config to service_role;

-- 生成默认高强度 64 位随机十六进制 Webhook 密钥（基于 Postgres 原生 CSPRNG gen_random_uuid，无需外部扩展）
insert into private_config.webhook_secrets (name, secret)
values ('notify_partner', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (name) do nothing;

-- 白名单身份解析函数改为读取非公开表 private_config.story_members
create or replace function public.story_member_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role
  from private_config.story_members as m
  where m.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
$$;

create or replace function public.is_story_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.story_member_role() is not null;
$$;

revoke all on function public.is_story_member() from public, anon;
grant execute on function public.is_story_member() to authenticated, service_role;

-- -------------------------------------------------------------------------
-- 2. 首屏合照私有读取与自动归档至私有桶的成员专属 RPC
-- -------------------------------------------------------------------------
create or replace function public.get_hero_photo()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_storage_path text;
  v_data_url text;
begin
  if not public.is_story_member() then
    return null;
  end if;

  select a.storage_path, a.data_url
  into v_storage_path, v_data_url
  from private_config.site_assets as a
  where a.key = 'hero';

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'storage_path', v_storage_path,
    'data_url', case when v_storage_path is null then v_data_url else null end
  );
end;
$$;

revoke all on function public.get_hero_photo() from public, anon;
grant execute on function public.get_hero_photo() to authenticated;

create or replace function public.set_hero_storage_path(p_path text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_story_member() then
    raise exception 'permission denied';
  end if;

  if p_path is null or char_length(trim(p_path)) = 0 then
    raise exception 'invalid storage path';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'story-gallery' and name = p_path
  ) then
    raise exception 'hero object not found in story-gallery';
  end if;

  insert into private_config.site_assets (key, storage_path, updated_at)
  values ('hero', p_path, now())
  on conflict (key) do update
  set storage_path = excluded.storage_path,
      updated_at = now();

  return true;
end;
$$;

revoke all on function public.set_hero_storage_path(text) from public, anon;
grant execute on function public.set_hero_storage_path(text) to authenticated;

-- -------------------------------------------------------------------------
-- 3. Webhook 密钥校验与通知收件人解析 RPC（仅限 service_role 调用）
-- -------------------------------------------------------------------------
create or replace function public.verify_notify_webhook(p_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_expected text;
  v_big text;
  v_little text;
begin
  if p_secret is null or char_length(p_secret) < 32 then
    return jsonb_build_object('valid', false);
  end if;

  select s.secret into v_expected
  from private_config.webhook_secrets as s
  where s.name = 'notify_partner';

  if v_expected is null or v_expected <> p_secret then
    return jsonb_build_object('valid', false);
  end if;

  select email into v_big from private_config.story_members where role = '大大布';
  select email into v_little from private_config.story_members where role = '小小二';

  return jsonb_build_object(
    'valid', true,
    'big_email', v_big,
    'little_email', v_little
  );
end;
$$;

revoke all on function public.verify_notify_webhook(text) from public, anon, authenticated;
grant execute on function public.verify_notify_webhook(text) to service_role;

-- 升级数据库通知触发器：附带 x-webhook-secret 请求头
create or replace function public.trigger_notify_partner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  payload jsonb;
  v_secret text;
begin
  select s.secret into v_secret
  from private_config.webhook_secrets as s
  where s.name = 'notify_partner';

  payload := jsonb_build_object(
    'type', TG_OP,
    'table', TG_TABLE_NAME,
    'schema', TG_TABLE_SCHEMA,
    'record', row_to_json(NEW),
    'old_record', case when TG_OP = 'UPDATE' then row_to_json(OLD) else null end
  );

  perform net.http_post(
    url := 'https://ewqxttklaaqxybldaklc.supabase.co/functions/v1/hyper-endpoint',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', 'sb_publishable_HzCozccJE_h16H9Mhepibw_yC1Q6TIY',
      'Authorization', 'Bearer sb_publishable_HzCozccJE_h16H9Mhepibw_yC1Q6TIY',
      'x-webhook-secret', coalesce(v_secret, '')
    ),
    body := payload
  );

  return NEW;
end;
$$;

revoke all on function public.trigger_notify_partner() from public, anon, authenticated;

drop trigger if exists notify_partner_on_memory on public.story_gallery_entries;
create trigger notify_partner_on_memory
after insert on public.story_gallery_entries
for each row execute function public.trigger_notify_partner();

drop trigger if exists notify_partner_on_letter on public.story_letters;
create trigger notify_partner_on_letter
after insert on public.story_letters
for each row execute function public.trigger_notify_partner();

drop trigger if exists notify_partner_on_perspective on public.memory_perspectives;
create trigger notify_partner_on_perspective
after insert or update on public.memory_perspectives
for each row execute function public.trigger_notify_partner();

-- -------------------------------------------------------------------------
-- 4. 相册表升级：乐观锁 updated_at、软删除 deleted_at、照片排序/批注/视频/原片归档
-- -------------------------------------------------------------------------
alter table public.story_gallery_entries
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz;

create or replace function public.set_story_gallery_entry_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists story_gallery_entries_updated_at on public.story_gallery_entries;
create trigger story_gallery_entries_updated_at
before update on public.story_gallery_entries
for each row execute function public.set_story_gallery_entry_updated_at();

alter table public.story_gallery_photos
  add column if not exists thumb_path text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists caption text not null default '',
  add column if not exists media_type text not null default 'image',
  add column if not exists orig_path text;

do $$ begin
  alter table public.story_gallery_photos
    add constraint story_gallery_photos_caption_len_check check (char_length(caption) <= 300);
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table public.story_gallery_photos
    add constraint story_gallery_photos_media_type_check check (media_type in ('image', 'video'));
exception when duplicate_object then null;
end $$;

-- 为历史照片初始化有序的 sort_order（仅针对同一 folder 下全部为 0 的未排序分组）
with ranked as (
  select
    p.id,
    (row_number() over (
      partition by p.folder
      order by
        coalesce((substring(p.storage_path from '/legacy/[^/]+/([0-9]+)\.webp$'))::int, 999999),
        p.created_at asc,
        p.id asc
    ) - 1) * 10 as next_order
  from public.story_gallery_photos as p
  where not exists (
    select 1 from public.story_gallery_photos as p2
    where p2.folder = p.folder and p2.sort_order <> 0
  )
)
update public.story_gallery_photos as target
set sort_order = ranked.next_order
from ranked
where target.id = ranked.id and target.sort_order <> ranked.next_order;

revoke all on public.story_gallery_entries, public.story_gallery_photos from anon;
grant select, insert, update, delete on public.story_gallery_entries to authenticated;
grant select, insert, update, delete on public.story_gallery_photos to authenticated;

-- 升级 story-gallery 私有桶：支持 HEIC 与 15s 内短视频归档，上限 25 MB
update storage.buckets
set public = false,
    file_size_limit = 26214400,
    allowed_mime_types = array[
      'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
      'video/mp4', 'video/webm', 'video/quicktime'
    ]
where id = 'story-gallery';

-- 开启相册两张核心表的 Realtime 实时广播
do $$ begin
  alter publication supabase_realtime add table public.story_gallery_entries;
exception when duplicate_object then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.story_gallery_photos;
exception when duplicate_object then null;
end $$;

-- -------------------------------------------------------------------------
-- 5. 信箱表升级：首次拆封 read_at、时光慢递 unlock_at、软删除 deleted_at、缩略图 thumb_path
-- -------------------------------------------------------------------------
alter table public.story_letters
  add column if not exists read_at timestamptz,
  add column if not exists unlock_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.story_letter_photos
  add column if not exists thumb_path text;

revoke all on public.story_letters, public.story_letter_photos from anon;
grant select, insert, update, delete on public.story_letters to authenticated;
grant select, insert, update, delete on public.story_letter_photos to authenticated;

drop policy if exists "Story members update their letter photos" on public.story_letter_photos;
create policy "Story members update their letter photos"
on public.story_letter_photos for update to authenticated
using (public.is_story_member() and author_id = (select auth.uid()))
with check (public.is_story_member() and author_id = (select auth.uid()));

-- 当只更新 read_at 时不篡改信件的 updated_at
create or replace function public.set_story_letter_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.read_at is distinct from old.read_at
     and new.title is not distinct from old.title
     and new.body is not distinct from old.body
     and new.date is not distinct from old.date
     and new.memory is not distinct from old.memory
     and new.unlock_at is not distinct from old.unlock_at
     and new.deleted_at is not distinct from old.deleted_at then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

-- 收信人拆开火漆封口标记已读（仅允许收信人在到达 unlock_at 后标记 read_at，不可改信件正文）
create or replace function public.mark_letter_read(p_letter_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_read_at timestamptz;
begin
  v_role := public.story_member_role();
  if v_role is null then
    raise exception 'permission denied';
  end if;

  update public.story_letters
  set read_at = coalesce(read_at, now())
  where id = p_letter_id
    and sender <> v_role
    and deleted_at is null
    and (unlock_at is null or unlock_at <= now())
  returning read_at into v_read_at;

  if v_read_at is null then
    select l.read_at into v_read_at
    from public.story_letters as l
    where l.id = p_letter_id;
  end if;

  return v_read_at;
end;
$$;

revoke all on function public.mark_letter_read(uuid) from public, anon;
grant execute on function public.mark_letter_read(uuid) to authenticated;

-- -------------------------------------------------------------------------
-- 6. 索引补齐（消除外键与排序查询全表扫描）
-- -------------------------------------------------------------------------
create index if not exists idx_gallery_photos_folder_sort
  on public.story_gallery_photos (folder, sort_order, created_at);

create index if not exists idx_letter_photos_letter_sort
  on public.story_letter_photos (letter_id, sort_order, created_at);

create index if not exists idx_story_letters_author_id
  on public.story_letters (author_id);

create index if not exists idx_memory_perspectives_author_id
  on public.memory_perspectives (author_id);
