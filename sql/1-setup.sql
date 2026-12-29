-- ============================================================================
--  병원 안전 QR ① 설치
--  실행 위치: Supabase → SQL Editor → 전체를 붙여넣고 Run
--
--  · sp_ 로 시작하는 표 4개와 함수만 새로 만듭니다. 기존 신고 시스템의 표·정책은 건드리지 않습니다.
--  · 여러 번 실행해도 저장된 기록은 지워지지 않습니다.
--  · 중간에 오류가 나면 전부 취소됩니다.
--  · 이어서 2-seed.sql(장소 기본자료)을 실행하세요.
--
--  권한표
--    장소 안내 보기            : 누구나
--    순찰 기록                 : 순찰 코드를 아는 사람
--    TBM 등록                  : 누구나 (TBM 이 켜진 장소에 한해)
--    순찰·TBM 기록 열람        : 마스터 · 안전보건 담당 · 시설팀장
--    장소 수정, 순찰 코드 변경 : 마스터 · 안전보건 담당
--    기록 수정·삭제            : 앱에서는 아무도 할 수 없음
--    백업 계정(role=backup)    : 백업 함수로 열람만
-- ============================================================================
begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.sp_places (
  code        text primary key check (code ~ '^[a-z0-9-]{2,40}$'),
  data        jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table if not exists public.sp_patrols (
  id           uuid primary key default gen_random_uuid(),
  at           timestamptz not null default now(),   -- 휴대폰 시계가 아닌 서버 시각
  place_code   text not null,
  place_name   text not null,                        -- 나중에 장소 이름이 바뀌어도 당시 이름을 남깁니다
  name         text not null,
  result       text not null default 'scan' check (result in ('scan','ok','bad')),
  checks       jsonb not null default '[]',
  memo         text not null default '',
  finished_at  timestamptz
);
create index if not exists sp_patrols_at on public.sp_patrols (at desc);

create table if not exists public.sp_tbms (
  id          uuid primary key default gen_random_uuid(),
  at          timestamptz not null default now(),
  place_code  text not null,
  place_name  text not null,
  title       text not null,
  company     text not null default '',
  leader      text not null,
  headcount   int  not null,
  data        jsonb not null,
  photo       text
);
create index if not exists sp_tbms_at on public.sp_tbms (at desc);

create table if not exists public.sp_settings (
  id           int primary key default 1 check (id = 1),
  patrol_hash  text
);
insert into public.sp_settings (id) values (1) on conflict (id) do nothing;

-- 표에는 아무도 직접 접근할 수 없습니다. 아래 함수로만 읽고 씁니다.
alter table public.sp_places   enable row level security;
alter table public.sp_patrols  enable row level security;
alter table public.sp_tbms     enable row level security;
alter table public.sp_settings enable row level security;
revoke all on public.sp_places, public.sp_patrols, public.sp_tbms, public.sp_settings from public, anon, authenticated;

-- 로그인한 사람의 역할. 해당 없으면 빈 문자열입니다.
create or replace function public.sp_role() returns text
language sql stable set search_path = '' as $$
  select case when (auth.jwt() -> 'app_metadata' ->> 'role') in ('master','manager','safety_staff')
              then  auth.jwt() -> 'app_metadata' ->> 'role' else '' end
$$;

-- ---------- 장소 ----------
create or replace function public.sp_place_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(p.data || jsonb_build_object('code', p.code)
                            order by coalesce((p.data ->> 'sort')::int, 999), p.code), '[]'::jsonb)
  from   public.sp_places p
  where  coalesce((p.data ->> 'active')::boolean, true) or public.sp_role() <> ''
$$;

create or replace function public.sp_place_save(p_code text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.sp_role() not in ('master','safety_staff') then
    raise exception '장소를 수정할 권한이 없습니다' using errcode = '42501';
  end if;
  if p_code is null or p_code !~ '^[a-z0-9-]{2,40}$' then
    raise exception '장소 코드는 영문 소문자·숫자·하이픈 2~40자여야 합니다';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or btrim(coalesce(p_data ->> 'name', '')) = '' then
    raise exception '장소 이름을 입력해 주세요';
  end if;
  if length(p_data::text) > 60000 then raise exception '장소 자료가 너무 깁니다'; end if;
  insert into public.sp_places (code, data, updated_at, updated_by)
  values (p_code, p_data - 'code', now(), public.sp_role())
  on conflict (code) do update
    set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
end $$;

-- ---------- 순찰 ----------
create or replace function public.sp_patrol_json(r public.sp_patrols) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'at', r.at, 'place', r.place_code, 'placeName', r.place_name,
    'name', r.name, 'result', r.result, 'checks', r.checks, 'memo', r.memo, 'finishedAt', r.finished_at)
$$;

-- 스캔 시각 기록. 같은 사람이 같은 장소를 10분 안에 다시 스캔하면 먼저 만든 기록을 돌려줍니다.
create or replace function public.sp_patrol_add(p_place text, p_name text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hash  text;
  v_name  text := btrim(coalesce(p_name, ''));
  v_place public.sp_places;
  v_row   public.sp_patrols;
begin
  select s.patrol_hash into v_hash from public.sp_settings s where s.id = 1;
  if v_hash is null then
    raise exception '순찰 코드가 아직 없습니다. 관리자 화면의 설정에서 먼저 정해 주세요';
  end if;
  if v_hash <> extensions.crypt(coalesce(p_code, ''), v_hash) then
    raise exception '순찰 코드가 맞지 않습니다' using errcode = '28P01';
  end if;
  if length(v_name) not between 1 and 30 then raise exception '이름을 1~30자로 입력해 주세요'; end if;

  select * into v_place from public.sp_places p where p.code = p_place;
  if not found or not coalesce((v_place.data ->> 'active')::boolean, true)
     or not coalesce((v_place.data ->> 'patrol')::boolean, false) then
    raise exception '순찰 대상 장소가 아닙니다';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_place || '/' || v_name));
  select * into v_row from public.sp_patrols t
  where  t.place_code = p_place and t.name = v_name and t.at > now() - interval '10 minutes'
  order  by t.at desc limit 1;
  if found then return public.sp_patrol_json(v_row) || '{"dup":true}'; end if;

  insert into public.sp_patrols (place_code, place_name, name)
  values (p_place, v_place.data ->> 'name', v_name) returning * into v_row;
  return public.sp_patrol_json(v_row);
end $$;

-- 점검 결과 덧붙이기. 스캔 후 2시간 안에 한 번만 할 수 있고, 스캔 시각은 바뀌지 않습니다.
create or replace function public.sp_patrol_finish(p_id uuid, p_result text, p_checks jsonb, p_memo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.sp_patrols;
begin
  if p_result is null or p_result not in ('ok','bad') then raise exception '점검 결과를 선택해 주세요'; end if;
  if jsonb_typeof(p_checks) is distinct from 'array' or length(p_checks::text) > 8000
     or length(coalesce(p_memo, '')) > 1000 then
    raise exception '점검 내용이 너무 깁니다';
  end if;
  update public.sp_patrols t
  set    result = p_result, checks = p_checks, memo = btrim(coalesce(p_memo, '')), finished_at = now()
  where  t.id = p_id and t.finished_at is null and t.at > now() - interval '2 hours'
  returning * into v_row;
  if not found then raise exception '이미 저장했거나 2시간이 지난 순찰입니다. QR을 다시 스캔해 주세요'; end if;
  return public.sp_patrol_json(v_row);
end $$;

create or replace function public.sp_patrol_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.sp_role() = '' then raise exception '로그인이 필요합니다' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(public.sp_patrol_json(t) order by t.at desc), '[]'::jsonb)
          from   public.sp_patrols t
          where  t.at >= (p_from::timestamp at time zone 'Asia/Seoul')
          and    t.at <  ((p_to + 1)::timestamp at time zone 'Asia/Seoul'));
end $$;

-- 순찰 코드 변경. 바꾸면 모든 휴대폰에서 새 코드를 한 번 다시 입력해야 합니다.
create or replace function public.sp_patrol_code_set(p_new text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.sp_role() not in ('master','safety_staff') then
    raise exception '순찰 코드를 바꿀 권한이 없습니다' using errcode = '42501';
  end if;
  if p_new is null or length(p_new) < 6 or octet_length(p_new) > 72 then
    raise exception '순찰 코드는 6자 이상이어야 합니다';
  end if;
  update public.sp_settings set patrol_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 8)) where id = 1;
end $$;

-- ---------- TBM ----------
create or replace function public.sp_tbm_add(p jsonb, p_photo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_place public.sp_places;
  v_row   public.sp_tbms;
  v_count int;
begin
  if jsonb_typeof(p) is distinct from 'object' or length(p::text) > 600000 then
    raise exception 'TBM 내용이 너무 깁니다';
  end if;
  if p_photo is not null and (length(p_photo) > 400000 or p_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then
    raise exception '사진을 저장할 수 없습니다';
  end if;
  if jsonb_typeof(p -> 'attendees') is distinct from 'array' then raise exception '참석자가 없습니다'; end if;
  v_count := jsonb_array_length(p -> 'attendees');
  if v_count not between 1 and 100 then raise exception '참석자는 1~100명이어야 합니다'; end if;
  if length(btrim(coalesce(p ->> 'title', '')))  not between 1 and 100
     or length(btrim(coalesce(p ->> 'leader', ''))) not between 1 and 30
     or length(coalesce(p ->> 'company', '')) > 60 then
    raise exception '작업명과 TBM 리더를 확인해 주세요';
  end if;

  select * into v_place from public.sp_places x where x.code = p ->> 'place';
  if not found or not coalesce((v_place.data ->> 'active')::boolean, true)
     or not coalesce((v_place.data ->> 'tbm')::boolean, false) then
    raise exception 'TBM 대상 장소가 아닙니다';
  end if;
  -- 장난 등록으로 저장공간이 차는 것을 막습니다.
  if (select count(*) from public.sp_tbms t where t.at > now() - interval '1 day') >= 200 then
    raise exception '하루 등록 한도를 넘었습니다. 안전관리자에게 알려 주세요';
  end if;

  insert into public.sp_tbms (place_code, place_name, title, company, leader, headcount, data, photo)
  values (v_place.code, v_place.data ->> 'name', btrim(p ->> 'title'), btrim(coalesce(p ->> 'company', '')),
          btrim(p ->> 'leader'), v_count, p, p_photo)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'at', v_row.at, 'placeName', v_row.place_name);
end $$;

create or replace function public.sp_tbm_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.sp_role() = '' then raise exception '로그인이 필요합니다' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', t.id, 'at', t.at, 'place', t.place_code, 'placeName', t.place_name, 'title', t.title,
            'company', t.company, 'leader', t.leader, 'headcount', t.headcount,
            'workTypes', t.data -> 'workTypes', 'keyRisk', t.data -> 'keyRisk') order by t.at desc), '[]'::jsonb)
          from   public.sp_tbms t
          where  t.at >= (p_from::timestamp at time zone 'Asia/Seoul')
          and    t.at <  ((p_to + 1)::timestamp at time zone 'Asia/Seoul'));
end $$;

create or replace function public.sp_tbm_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.sp_role() = '' then raise exception '로그인이 필요합니다' using errcode = '42501'; end if;
  return (select t.data || jsonb_build_object('id', t.id, 'at', t.at, 'placeName', t.place_name, 'photo', t.photo)
          from public.sp_tbms t where t.id = p_id);
end $$;

-- ---------- 백업 (읽기만) ----------
-- 순찰 코드(sp_settings)는 내려주지 않습니다. 사진은 용량이 커서 한 장씩 따로 받습니다.
create or replace function public.sp_backup(p_table text, p_offset int, p_limit int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint;
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'backup' then
    raise exception '백업 계정만 쓸 수 있습니다' using errcode = '42501';
  end if;
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 500 then
    raise exception '범위가 잘못되었습니다';
  end if;
  if p_table = 'sp_places' then
    select count(*) into v_total from public.sp_places;
    select jsonb_agg(to_jsonb(x) || jsonb_build_object('id', x.code)) into v_rows
    from (select * from public.sp_places order by code offset p_offset limit p_limit) x;
  elsif p_table = 'sp_patrols' then
    select count(*) into v_total from public.sp_patrols;
    select jsonb_agg(to_jsonb(x)) into v_rows
    from (select * from public.sp_patrols order by at, id offset p_offset limit p_limit) x;
  elsif p_table = 'sp_tbms' then
    select count(*) into v_total from public.sp_tbms;
    select jsonb_agg(to_jsonb(x)) into v_rows
    from (select t.id, t.at, t.place_code, t.place_name, t.title, t.company, t.leader, t.headcount, t.data,
                 t.photo is not null as has_photo
          from public.sp_tbms t order by t.at, t.id offset p_offset limit p_limit) x;
  else
    raise exception '백업 대상이 아닙니다';
  end if;
  return jsonb_build_object('total', v_total, 'rows', coalesce(v_rows, '[]'::jsonb));
end $$;

create or replace function public.sp_backup_photo(p_id uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'backup' then
    raise exception '백업 계정만 쓸 수 있습니다' using errcode = '42501';
  end if;
  return (select t.photo from public.sp_tbms t where t.id = p_id);
end $$;

-- 실행 권한: 필요한 함수만 엽니다.
revoke execute on function
  public.sp_role(), public.sp_place_list(), public.sp_place_save(text, jsonb),
  public.sp_patrol_json(public.sp_patrols), public.sp_patrol_add(text, text, text),
  public.sp_patrol_finish(uuid, text, jsonb, text), public.sp_patrol_list(date, date),
  public.sp_patrol_code_set(text), public.sp_tbm_add(jsonb, text),
  public.sp_tbm_list(date, date), public.sp_tbm_get(uuid),
  public.sp_backup(text, int, int), public.sp_backup_photo(uuid)
from public, anon, authenticated;
grant execute on function
  public.sp_role(), public.sp_place_list(), public.sp_patrol_add(text, text, text),
  public.sp_patrol_finish(uuid, text, jsonb, text), public.sp_tbm_add(jsonb, text)
to anon, authenticated;
grant execute on function
  public.sp_place_save(text, jsonb), public.sp_patrol_list(date, date), public.sp_patrol_code_set(text),
  public.sp_tbm_list(date, date), public.sp_tbm_get(uuid),
  public.sp_backup(text, int, int), public.sp_backup_photo(uuid)
to authenticated;

commit;

-- 확인표: 세 줄 모두 '정상'이어야 합니다.
select '표 4개 잠금' as 항목,
       case when count(*) = 4 and bool_and(c.relrowsecurity)
             and not bool_or(has_table_privilege('anon', c.oid, 'select, insert, update, delete')
                          or has_table_privilege('authenticated', c.oid, 'select, insert, update, delete'))
            then '정상' else '확인 필요' end as 결과
from   pg_class c join pg_namespace n on n.oid = c.relnamespace
where  n.nspname = 'public' and c.relname in ('sp_places','sp_patrols','sp_tbms','sp_settings')
union all
select '로그인 없이 쓰는 함수 5개', case when count(*) = 5 then '정상' else '확인 필요' end
from   pg_proc p join pg_namespace n on n.oid = p.pronamespace
where  n.nspname = 'public' and p.proname like 'sp\_%' and has_function_privilege('anon', p.oid, 'execute')
union all
select '로그인 후 쓰는 함수 12개', case when count(*) = 12 then '정상' else '확인 필요' end
from   pg_proc p join pg_namespace n on n.oid = p.pronamespace
where  n.nspname = 'public' and p.proname like 'sp\_%' and has_function_privilege('authenticated', p.oid, 'execute');
