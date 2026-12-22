-- =========================================================================
-- 007-creative-universe-upgrades.sql
-- 创意升级脚本（第一、二、三点）：
--   1. 足迹地图字段：story_gallery_entries.(place_name, map_x, map_y) 及归一化坐标约束
--   2. 记忆盲盒与伴侣手账盖戳：memory_perspectives.(blind_box, partner_stamp)
--   3. 跨成员安全盖戳 RPC：public.toggle_perspective_stamp（不篡改 updated_at）
--   4. 通知触发器精细化：仅当心声正文 body 实际变更且非空时才触发邮件通知，避免盖戳邮件轰炸
-- 幂等：可安全重复执行，存量历史心声默认 blind_box = false（不误锁旧回忆）。
-- =========================================================================

-- -------------------------------------------------------------------------
-- 1. 相册回忆表：新增足迹城市名称与归一化地图坐标 (0..1)
-- -------------------------------------------------------------------------
alter table public.story_gallery_entries
  add column if not exists place_name text not null default '',
  add column if not exists map_x real,
  add column if not exists map_y real;

do $$ begin
  alter table public.story_gallery_entries
    add constraint story_gallery_entries_place_len_check
    check (char_length(place_name) <= 40);
exception when duplicate_object then null;
end $$;

do $$ begin
  alter table public.story_gallery_entries
    add constraint story_gallery_entries_map_coords_check
    check (
      (map_x is null and map_y is null)
      or (
        map_x is not null
        and map_y is not null
        and map_x >= 0 and map_x <= 1
        and map_y >= 0 and map_y <= 1
      )
    );
exception when duplicate_object then null;
end $$;

revoke all on public.story_gallery_entries from anon;
grant select, insert, update, delete on public.story_gallery_entries to authenticated;

-- -------------------------------------------------------------------------
-- 2. 双人视角（心声）表：新增记忆盲盒开关与伴侣手账互动印章
-- -------------------------------------------------------------------------
alter table public.memory_perspectives
  add column if not exists blind_box boolean not null default false,
  add column if not exists partner_stamp text;

do $$ begin
  alter table public.memory_perspectives
    add constraint memory_perspectives_stamp_check
    check (
      partner_stamp is null
      or partner_stamp in ('same_here', 'misremembered', 'heart_flutter', 'hug')
    );
exception when duplicate_object then null;
end $$;

revoke all on public.memory_perspectives from anon;
grant select, insert, update, delete on public.memory_perspectives to authenticated;

-- 当仅更新伴侣印章 partner_stamp 时，保持原作者心声的 updated_at 不变
create or replace function public.set_memory_perspective_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.partner_stamp is distinct from old.partner_stamp
     and new.body is not distinct from old.body
     and new.blind_box is not distinct from old.blind_box then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists memory_perspectives_updated_at on public.memory_perspectives;
create trigger memory_perspectives_updated_at
before update on public.memory_perspectives
for each row execute function public.set_memory_perspective_updated_at();

-- -------------------------------------------------------------------------
-- 3. 收紧心声通知触发器：仅正文 body 新增或实质变化时才发送伴侣提醒邮件
-- -------------------------------------------------------------------------
drop trigger if exists notify_partner_on_perspective on public.memory_perspectives;
drop trigger if exists notify_partner_on_perspective_insert on public.memory_perspectives;
drop trigger if exists notify_partner_on_perspective_update on public.memory_perspectives;

create trigger notify_partner_on_perspective_insert
after insert on public.memory_perspectives
for each row
when (char_length(trim(new.body)) > 0)
execute function public.trigger_notify_partner();

create trigger notify_partner_on_perspective_update
after update on public.memory_perspectives
for each row
when (old.body is distinct from new.body and char_length(trim(new.body)) > 0)
execute function public.trigger_notify_partner();

-- -------------------------------------------------------------------------
-- 4. 伴侣手账盖戳专属 RPC（允许且仅允许另一半在对方心声上盖戳/取消盖戳）
-- -------------------------------------------------------------------------
create or replace function public.toggle_perspective_stamp(
  p_folder text,
  p_target_author text,
  p_stamp text
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_clean text;
  v_saved text;
begin
  v_role := public.story_member_role();
  if v_role is null then
    raise exception 'permission denied';
  end if;

  if p_target_author is null
     or p_target_author not in ('大大布', '小小二')
     or p_target_author = v_role then
    raise exception 'cannot stamp own or invalid perspective';
  end if;

  v_clean := nullif(trim(coalesce(p_stamp, '')), '');
  if v_clean is not null
     and v_clean not in ('same_here', 'misremembered', 'heart_flutter', 'hug') then
    raise exception 'invalid perspective stamp';
  end if;

  update public.memory_perspectives
  set partner_stamp = v_clean
  where folder = p_folder
    and author = p_target_author
  returning partner_stamp into v_saved;

  if not found then
    raise exception 'target perspective not found';
  end if;

  return v_saved;
end;
$$;

revoke all on function public.toggle_perspective_stamp(text, text, text) from public, anon;
grant execute on function public.toggle_perspective_stamp(text, text, text) to authenticated;
