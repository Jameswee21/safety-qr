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
--    순찰·TBM 기록 수정·삭제   : 마스터 (고치기 전 내용과 사유가 남고, 삭제한 기록도 DB에는 보관)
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
-- 수정·삭제 이력 [{at, action, reason, before}]. 삭제한 기록은 지우지 않고 deleted_at 만 채워 화면에서 숨깁니다.
alter table public.sp_patrols add column if not exists history    jsonb not null default '[]';
alter table public.sp_patrols add column if not exists deleted_at timestamptz;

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
alter table public.sp_tbms add column if not exists history    jsonb not null default '[]';
alter table public.sp_tbms add column if not exists deleted_at timestamptz;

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

-- 화면에 보여 줄 수정 이력. 이전 값(before)은 내려주지 않고 항목 이름만 알려 줍니다.
create or replace function public.sp_edits(p_history jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', e.v -> 'at', 'reason', e.v -> 'reason',
           'fields', (select jsonb_agg(k) from jsonb_object_keys(e.v -> 'before') k)) order by e.o), '[]'::jsonb)
  from   jsonb_array_elements(p_history) with ordinality e(v, o)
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
  where  t.place_code = p_place and t.name = v_name and t.at > now() - interval '10 minutes' and t.deleted_at is null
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
  and    t.result = 'scan' and t.deleted_at is null      -- 마스터가 먼저 고치거나 지운 기록은 덮어쓰지 않습니다
  returning * into v_row;
  if not found then raise exception '이미 저장했거나 2시간이 지난 순찰입니다. QR을 다시 스캔해 주세요'; end if;
  return public.sp_patrol_json(v_row);
end $$;

create or replace function public.sp_patrol_list(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.sp_role() = '' then raise exception '로그인이 필요합니다' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(public.sp_patrol_json(t)
                   || jsonb_build_object('rev', jsonb_array_length(t.history), 'edits', public.sp_edits(t.history)) order by t.at desc), '[]'::jsonb)
          from   public.sp_patrols t
          where  t.deleted_at is null
          and    t.at >= (p_from::timestamp at time zone 'Asia/Seoul')
          and    t.at <  ((p_to + 1)::timestamp at time zone 'Asia/Seoul'));
end $$;

-- 마스터의 수정. 순찰 시각과 장소는 바꿀 수 없고, 고치기 전 값이 이력에 남습니다.
-- p = {name, result, memo, checks: [true|false|null, …]}. 점검 항목은 그대로 두고 표시만 바꿉니다.
create or replace function public.sp_patrol_update(p_id uuid, p_rev int, p jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row    public.sp_patrols;
  v_checks jsonb;
  v_old    jsonb;
  v_new    jsonb;
  v_before jsonb;
begin
  if public.sp_role() <> 'master' then
    raise exception '순찰 기록은 마스터만 수정할 수 있습니다' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then raise exception '수정 사유를 1~200자로 입력해 주세요'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception '수정할 내용이 없습니다'; end if;

  select * into v_row from public.sp_patrols t where t.id = p_id and t.deleted_at is null for update;
  if not found then raise exception '순찰 기록을 찾을 수 없습니다'; end if;
  if p_rev is distinct from jsonb_array_length(v_row.history) then
    raise exception '그사이 다른 곳에서 고친 기록입니다. 목록을 다시 열어 주세요';
  end if;
  if length(btrim(coalesce(p ->> 'name', ''))) not between 1 and 30 then raise exception '이름을 1~30자로 입력해 주세요'; end if;
  if length(coalesce(p ->> 'memo', '')) > 1000 then raise exception '특이사항이 너무 깁니다'; end if;
  if coalesce(p ->> 'result', '') not in ('ok','bad') and (p ->> 'result') is distinct from v_row.result then
    raise exception '점검 결과를 선택해 주세요';
  end if;
  if jsonb_typeof(p -> 'checks') is distinct from 'array' or jsonb_array_length(p -> 'checks') <> jsonb_array_length(v_row.checks) then
    raise exception '점검 항목이 원래 기록과 맞지 않습니다. 목록을 다시 열어 주세요';
  end if;
  select coalesce(jsonb_agg(e.v || jsonb_build_object('ok', (p -> 'checks' ->> (e.o - 1)::int)::boolean) order by e.o), '[]'::jsonb)
  into   v_checks from jsonb_array_elements(v_row.checks) with ordinality e(v, o);
  if p ->> 'result' <> 'bad' and exists (select from jsonb_array_elements(v_checks) c where c ->> 'ok' = 'false') then
    raise exception '이상으로 표시한 항목이 있으면 결과도 이상이어야 합니다';
  end if;

  v_old := jsonb_build_object('name', v_row.name, 'result', v_row.result, 'memo', v_row.memo, 'checks', v_row.checks);
  v_new := jsonb_build_object('name', btrim(p ->> 'name'), 'result', p ->> 'result', 'memo', btrim(coalesce(p ->> 'memo', '')), 'checks', v_checks);
  select jsonb_object_agg(o.key, o.value) into v_before from jsonb_each(v_old) o where v_new -> o.key is distinct from o.value;
  if v_before is null then raise exception '바뀐 내용이 없습니다'; end if;

  update public.sp_patrols t
  set    name = v_new ->> 'name', result = v_new ->> 'result', memo = v_new ->> 'memo', checks = v_checks,
         history = t.history || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'edit', 'reason', btrim(p_reason), 'before', v_before))
  where  t.id = p_id;
  return jsonb_build_object('id', p_id, 'rev', p_rev + 1);
end $$;

-- 마스터의 삭제. 화면에서만 사라지고 DB와 백업에는 남습니다.
create or replace function public.sp_patrol_delete(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.sp_role() <> 'master' then
    raise exception '순찰 기록은 마스터만 삭제할 수 있습니다' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then raise exception '삭제 사유를 1~200자로 입력해 주세요'; end if;
  update public.sp_patrols t
  set    deleted_at = now(),
         history = t.history || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'delete', 'reason', btrim(p_reason)))
  where  t.id = p_id and t.deleted_at is null;
  if not found then raise exception '순찰 기록을 찾을 수 없습니다'; end if;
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
          where  t.deleted_at is null
          and    t.at >= (p_from::timestamp at time zone 'Asia/Seoul')
          and    t.at <  ((p_to + 1)::timestamp at time zone 'Asia/Seoul'));
end $$;

create or replace function public.sp_tbm_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.sp_role() = '' then raise exception '로그인이 필요합니다' using errcode = '42501'; end if;
  return (select t.data || jsonb_build_object('id', t.id, 'at', t.at, 'placeName', t.place_name, 'photo', t.photo,
            'rev', jsonb_array_length(t.history),
            'edits', public.sp_edits(t.history))
          from public.sp_tbms t where t.id = p_id and t.deleted_at is null);
end $$;

-- 마스터의 수정. 실시 일시·작업 종류·위험요인·서명·사진은 바꿀 수 없고, 고치기 전 값이 이력에 남습니다.
-- p.attendees 는 [{i: 원래 순번(0부터), name}] 입니다. 뺀 사람만 사라지고 서명은 원래 것을 그대로 씁니다.
create or replace function public.sp_tbm_update(p_id uuid, p_rev int, p jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row    public.sp_tbms;
  v_new    jsonb;
  v_before jsonb;
  v_old    jsonb;
  v_list   jsonb;
  v_place  text;
  v_n      int;
  k        text;
begin
  if public.sp_role() <> 'master' then
    raise exception 'TBM 기록은 마스터만 수정할 수 있습니다' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then raise exception '수정 사유를 1~200자로 입력해 주세요'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception '수정할 내용이 없습니다'; end if;

  select * into v_row from public.sp_tbms t where t.id = p_id and t.deleted_at is null for update;
  if not found then raise exception 'TBM 기록을 찾을 수 없습니다'; end if;
  if p_rev is distinct from jsonb_array_length(v_row.history) then
    raise exception '그사이 다른 곳에서 고친 기록입니다. 일지를 다시 열어 주세요';
  end if;
  if length(btrim(coalesce(p ->> 'title', '')))  not between 1 and 100
     or length(btrim(coalesce(p ->> 'leader', ''))) not between 1 and 30
     or length(btrim(coalesce(p ->> 'company', ''))) > 60 then
    raise exception '작업명과 TBM 리더를 확인해 주세요';
  end if;
  if length(coalesce(p ->> 'work', '')) > 1000 or length(coalesce(p ->> 'note', '')) > 1000
     or length(coalesce(p ->> 'keyRisk', '')) > 200 then
    raise exception '내용이 너무 깁니다';
  end if;

  v_place := v_row.place_name;
  if p ->> 'place' is distinct from v_row.place_code then
    select x.data ->> 'name' into v_place from public.sp_places x
    where  x.code = p ->> 'place' and coalesce((x.data ->> 'tbm')::boolean, false);
    if not found then raise exception 'TBM 대상 장소가 아닙니다'; end if;
  end if;

  v_new := jsonb_build_object('place', p ->> 'place', 'title', btrim(p ->> 'title'), 'company', btrim(coalesce(p ->> 'company', '')),
    'leader', btrim(p ->> 'leader'), 'work', btrim(coalesce(p ->> 'work', '')), 'note', btrim(coalesce(p ->> 'note', '')),
    'keyRisk', coalesce(p ->> 'keyRisk', ''));

  -- 참석자: 이름 고치기와 빼기만 됩니다.
  v_old := v_row.data -> 'attendees';
  if jsonb_typeof(p -> 'attendees') is distinct from 'array' then raise exception '참석자가 없습니다'; end if;
  v_n := jsonb_array_length(p -> 'attendees');
  if v_n < 1 then raise exception '참석자는 한 명 이상 있어야 합니다'; end if;
  if (select count(distinct (a ->> 'i')::int) <> v_n
          or bool_or(coalesce((a ->> 'i')::int, -1) not between 0 and jsonb_array_length(v_old) - 1)
          or bool_or(length(btrim(coalesce(a ->> 'name', ''))) not between 1 and 30)
      from jsonb_array_elements(p -> 'attendees') a) then
    raise exception '참석자 이름을 확인해 주세요';
  end if;
  select jsonb_agg((v_old -> (a ->> 'i')::int) || jsonb_build_object('name', btrim(a ->> 'name')) order by (a ->> 'i')::int)
  into   v_list from jsonb_array_elements(p -> 'attendees') a;
  v_new := v_new || jsonb_build_object('attendees', v_list);

  -- 보호구·작업 전 확인: 항목은 그대로 두고 확인 표시만 바꿉니다. p.ppe, p.checks 는 [true, false, …] 입니다.
  foreach k in array array['ppe', 'checks'] loop
    v_old := v_row.data -> k;
    continue when jsonb_typeof(v_old) is distinct from 'array';
    if jsonb_typeof(p -> k) is distinct from 'array' or jsonb_array_length(p -> k) <> jsonb_array_length(v_old) then
      raise exception '확인 항목이 원래 기록과 맞지 않습니다. 일지를 다시 열어 주세요';
    end if;
    select coalesce(jsonb_agg(e.v || jsonb_build_object('ok', coalesce((p -> k ->> (e.o - 1)::int)::boolean, false)) order by e.o), '[]'::jsonb)
    into   v_list from jsonb_array_elements(v_old) with ordinality e(v, o);
    v_new := v_new || jsonb_build_object(k, v_list);
  end loop;

  select jsonb_object_agg(n.key, v_row.data -> n.key) into v_before
  from   jsonb_each(v_new) n
  where  v_row.data -> n.key is distinct from n.value
  and    not (n.value = '""'::jsonb and coalesce(v_row.data ->> n.key, '') = '');
  if v_before is null then raise exception '바뀐 내용이 없습니다'; end if;
  if v_before ? 'place' then v_before := v_before || jsonb_build_object('placeName', v_row.place_name); end if;

  update public.sp_tbms t
  set    place_code = v_new ->> 'place', place_name = v_place, title = v_new ->> 'title', company = v_new ->> 'company',
         leader = v_new ->> 'leader', headcount = v_n, data = t.data || v_new,
         history = t.history || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'edit', 'reason', btrim(p_reason), 'before', v_before))
  where  t.id = p_id;
  return jsonb_build_object('id', p_id, 'rev', p_rev + 1);
end $$;

-- 마스터의 삭제. 화면에서만 사라지고 DB와 백업에는 남습니다.
create or replace function public.sp_tbm_delete(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.sp_role() <> 'master' then
    raise exception 'TBM 기록은 마스터만 삭제할 수 있습니다' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 200 then raise exception '삭제 사유를 1~200자로 입력해 주세요'; end if;
  update public.sp_tbms t
  set    deleted_at = now(),
         history = t.history || jsonb_build_array(jsonb_build_object('at', now(), 'action', 'delete', 'reason', btrim(p_reason)))
  where  t.id = p_id and t.deleted_at is null;
  if not found then raise exception 'TBM 기록을 찾을 수 없습니다'; end if;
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
                 t.history, t.deleted_at, t.photo is not null as has_photo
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
  public.sp_role(), public.sp_edits(jsonb), public.sp_place_list(), public.sp_place_save(text, jsonb),
  public.sp_patrol_update(uuid, int, jsonb, text), public.sp_patrol_delete(uuid, text),
  public.sp_patrol_json(public.sp_patrols), public.sp_patrol_add(text, text, text),
  public.sp_patrol_finish(uuid, text, jsonb, text), public.sp_patrol_list(date, date),
  public.sp_patrol_code_set(text), public.sp_tbm_add(jsonb, text),
  public.sp_tbm_list(date, date), public.sp_tbm_get(uuid),
  public.sp_tbm_update(uuid, int, jsonb, text), public.sp_tbm_delete(uuid, text),
  public.sp_backup(text, int, int), public.sp_backup_photo(uuid)
from public, anon, authenticated;
grant execute on function
  public.sp_role(), public.sp_place_list(), public.sp_patrol_add(text, text, text),
  public.sp_patrol_finish(uuid, text, jsonb, text), public.sp_tbm_add(jsonb, text)
to anon, authenticated;
grant execute on function
  public.sp_place_save(text, jsonb), public.sp_patrol_list(date, date), public.sp_patrol_code_set(text),
  public.sp_patrol_update(uuid, int, jsonb, text), public.sp_patrol_delete(uuid, text),
  public.sp_tbm_list(date, date), public.sp_tbm_get(uuid),
  public.sp_tbm_update(uuid, int, jsonb, text), public.sp_tbm_delete(uuid, text),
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
select '로그인 후 쓰는 함수 16개', case when count(*) = 16 then '정상' else '확인 필요' end
from   pg_proc p join pg_namespace n on n.oid = p.pronamespace
where  n.nspname = 'public' and p.proname like 'sp\_%' and has_function_privilege('authenticated', p.oid, 'execute');
