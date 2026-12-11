-- 생각의 방 (/room/) Supabase 설정
-- Supabase 대시보드 [SQL Editor]에 통째로 붙여넣고 실행하면 됩니다. 여러 번 실행해도 안전합니다.
-- 사이트(공개 키 anon)가 할 수 있는 일: 숨기지 않은 포스트잇 읽기, 포스트잇 붙이기, 신고하기, 단어 제안하기. 그 외(수정·삭제·제안 읽기)는 불가.

-- 포스트잇
create table if not exists public.notes (
  id           text primary key check (id ~ '^[a-z0-9]{6,24}$'),
  concept      text not null check (concept ~ '^[a-z0-9-]{1,30}$'),
  body         text not null check (char_length(body) between 2 and 140),
  name         text not null default '' check (char_length(name) <= 12),
  created_at   timestamptz not null default now(),
  report_count int not null default 0,
  hidden       boolean not null default false,  -- 직접 내릴 때 true. 신고 3번이면 자동으로 true
  memo         text,
  -- 링크·전화번호·이메일은 저장 거부
  constraint no_contact check (
    (body || ' ' || name) !~* '(https?://|www\.|\.(com|net|kr|io|me|ly|co)\M)'
    and (body || ' ' || name) !~ '[0-9]{2,4}[ .-]?[0-9]{3,4}[ .-]?[0-9]{4}'
    and (body || ' ' || name) !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.'
  )
);
create index if not exists notes_concept_idx on public.notes (concept, created_at desc) where not hidden;

alter table public.notes enable row level security;
drop policy if exists "보이는 포스트잇 읽기" on public.notes;
create policy "보이는 포스트잇 읽기" on public.notes for select to anon using (not hidden);
drop policy if exists "포스트잇 붙이기" on public.notes;
create policy "포스트잇 붙이기" on public.notes for insert to anon with check (report_count = 0 and not hidden);

revoke all on public.notes from anon, authenticated;
grant select (id, concept, body, name, created_at) on public.notes to anon;
grant insert (id, concept, body, name) on public.notes to anon;

-- 도배 방지: 1분에 60장이 넘게 들어오면 잠시 거부
create or replace function public.notes_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.notes where created_at > now() - interval '1 minute') >= 60 then
    raise exception 'too many notes, try again later';
  end if;
  new.created_at := now();
  new.report_count := 0;
  new.hidden := false;
  return new;
end $$;
drop trigger if exists notes_rate_limit on public.notes;
create trigger notes_rate_limit before insert on public.notes for each row execute function public.notes_rate_limit();

-- 신고: 사이트는 이 함수만 부를 수 있음. 3번 쌓이면 자동 숨김
create or replace function public.report_note(note_id text) returns void
language sql security definer set search_path = public as $$
  update public.notes
     set report_count = report_count + 1,
         hidden = hidden or report_count + 1 >= 3
   where id = note_id;
$$;
revoke all on function public.report_note(text) from public;
grant execute on function public.report_note(text) to anon;

-- 단어 제안 (사이트는 넣기만, 읽기는 대시보드에서)
create table if not exists public.suggestions (
  id         bigint generated always as identity primary key,
  word       text not null check (char_length(word) between 1 and 20),
  why        text not null default '' check (char_length(why) <= 120),
  created_at timestamptz not null default now()
);
alter table public.suggestions enable row level security;
drop policy if exists "단어 제안하기" on public.suggestions;
create policy "단어 제안하기" on public.suggestions for insert to anon with check (true);
revoke all on public.suggestions from anon, authenticated;
grant insert (word, why) on public.suggestions to anon;

-- 규진이 확인할 때 보기 좋은 목록: 신고 들어온 포스트잇
create or replace view public.reported_notes with (security_invoker = true) as
  select id, concept, body, name, created_at, report_count, hidden from public.notes
  where report_count > 0 order by report_count desc, created_at desc;
revoke all on public.reported_notes from anon, authenticated;

-- 소원의 별: 소원 (사이트는 읽기·빌기·신고만)
create table if not exists public.wishes (
  id           text primary key check (id ~ '^[a-z0-9]{6,24}$'),
  body         text not null check (char_length(body) between 2 and 80),
  name         text not null default '' check (char_length(name) <= 12),
  created_at   timestamptz not null default now(),
  report_count int not null default 0,
  hidden       boolean not null default false,
  constraint wish_no_contact check (
    (body || ' ' || name) !~* '(https?://|www\.|\.(com|net|kr|io|me|ly|co)\M)'
    and (body || ' ' || name) !~ '[0-9]{2,4}[ .-]?[0-9]{3,4}[ .-]?[0-9]{4}'
    and (body || ' ' || name) !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.'
  )
);
create index if not exists wishes_recent_idx on public.wishes (created_at desc) where not hidden;
alter table public.wishes enable row level security;
drop policy if exists "보이는 소원 읽기" on public.wishes;
create policy "보이는 소원 읽기" on public.wishes for select to anon using (not hidden);
drop policy if exists "소원 빌기" on public.wishes;
create policy "소원 빌기" on public.wishes for insert to anon with check (report_count = 0 and not hidden);
revoke all on public.wishes from anon, authenticated;
grant select (id, body, name, created_at) on public.wishes to anon;
grant insert (id, body, name) on public.wishes to anon;

create or replace function public.wishes_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.wishes where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'too many wishes, try again later';
  end if;
  new.created_at := now();
  new.report_count := 0;
  new.hidden := false;
  return new;
end $$;
drop trigger if exists wishes_rate_limit on public.wishes;
create trigger wishes_rate_limit before insert on public.wishes for each row execute function public.wishes_rate_limit();

create or replace function public.report_wish(wish_id text) returns void
language sql security definer set search_path = public as $$
  update public.wishes
     set report_count = report_count + 1,
         hidden = hidden or report_count + 1 >= 3
   where id = wish_id;
$$;
revoke all on function public.report_wish(text) from public;
grant execute on function public.report_wish(text) to anon;

-- 소원에 마음 보태기: ♡(hearts) 🙏(prays). 사이트는 cheer_wish 함수로 1씩만 올릴 수 있음
alter table public.wishes add column if not exists hearts int not null default 0;
alter table public.wishes add column if not exists prays int not null default 0;
grant select (hearts, prays) on public.wishes to anon;
create or replace function public.cheer_wish(wish_id text, kind text) returns void
language sql security definer set search_path = public as $$
  update public.wishes
     set hearts = hearts + (case when kind = 'heart' then 1 else 0 end),
         prays  = prays  + (case when kind = 'pray'  then 1 else 0 end)
   where id = wish_id and not hidden;
$$;
revoke all on function public.cheer_wish(text, text) from public;
grant execute on function public.cheer_wish(text, text) to anon;

-- 돌에 '나도 그래' 공감: 사이트는 metoo_note 함수로 1씩만 올릴 수 있음 (공감이 쌓이면 돌이 살짝 커지고 따뜻하게 빛남)
alter table public.notes add column if not exists metoo int not null default 0;
grant select (metoo) on public.notes to anon;
create or replace function public.metoo_note(note_id text) returns void
language sql security definer set search_path = public as $$
  update public.notes set metoo = metoo + 1 where id = note_id and not hidden;
$$;
revoke all on function public.metoo_note(text) from public;
grant execute on function public.metoo_note(text) to anon;

-- 나의 북극성: 배를 타고 바다 끝까지 나가면 남기는 비전 (사이트는 넣기·읽기만)
create table if not exists public.visions (
  id           text primary key check (id ~ '^[a-z0-9]{6,24}$'),
  body         text not null check (char_length(body) between 2 and 120),
  name         text not null default '' check (char_length(name) <= 12),
  created_at   timestamptz not null default now(),
  report_count int not null default 0,
  hidden       boolean not null default false,
  constraint vision_no_contact check (
    (body || ' ' || name) !~* '(https?://|www\.|\.(com|net|kr|io|me|ly|co)\M)'
    and (body || ' ' || name) !~ '[0-9]{2,4}[ .-]?[0-9]{3,4}[ .-]?[0-9]{4}'
    and (body || ' ' || name) !~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.'
  )
);
create index if not exists visions_recent_idx on public.visions (created_at desc) where not hidden;
alter table public.visions enable row level security;
drop policy if exists "보이는 북극성 읽기" on public.visions;
create policy "보이는 북극성 읽기" on public.visions for select to anon using (not hidden);
drop policy if exists "북극성 남기기" on public.visions;
create policy "북극성 남기기" on public.visions for insert to anon with check (report_count = 0 and not hidden);
revoke all on public.visions from anon, authenticated;
grant select (id, body, name, created_at) on public.visions to anon;
grant insert (id, body, name) on public.visions to anon;
create or replace function public.visions_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.visions where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'too many visions, try again later';
  end if;
  new.created_at := now(); new.report_count := 0; new.hidden := false;
  return new;
end $$;
drop trigger if exists visions_rate_limit on public.visions;
create trigger visions_rate_limit before insert on public.visions for each row execute function public.visions_rate_limit();
create or replace function public.report_vision(vision_id text) returns void
language sql security definer set search_path = public as $$
  update public.visions set report_count = report_count + 1, hidden = hidden or report_count + 1 >= 3 where id = vision_id;
$$;
revoke all on function public.report_vision(text) from public;
grant execute on function public.report_vision(text) to anon;

-- 2026-12-11 오픈 전 점검: 트리거 함수는 API(rpc)로 직접 부를 일이 없으므로 실행 권한 회수
revoke execute on function public.notes_rate_limit() from public, anon, authenticated;
revoke execute on function public.wishes_rate_limit() from public, anon, authenticated;
revoke execute on function public.visions_rate_limit() from public, anon, authenticated;
