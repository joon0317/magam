-- 마감표 일기 동기화용 표와 보안 규칙
-- Supabase 대시보드 → SQL Editor → New query에 전부 붙여 넣고 Run 하세요. 여러 번 실행해도 안전합니다.

-- 한 사람의 항목 하나가 한 줄입니다. key 예: 'diary:2027-01-01', 'manual', 'done', 'meta:salt'
-- data에는 브라우저에서 일기 비밀번호로 암호화한 글만 들어갑니다(meta:salt 제외).
create table if not exists public.vault (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key        text not null check (char_length(key) <= 64),
  data       text not null check (char_length(data) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- 보안 규칙: 로그인한 사람은 자기 줄만 읽고 쓰고 지울 수 있습니다.
alter table public.vault enable row level security;

drop policy if exists "vault: read own"   on public.vault;
drop policy if exists "vault: insert own" on public.vault;
drop policy if exists "vault: update own" on public.vault;
drop policy if exists "vault: delete own" on public.vault;

create policy "vault: read own"   on public.vault for select to authenticated using ((select auth.uid()) = user_id);
create policy "vault: insert own" on public.vault for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "vault: update own" on public.vault for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "vault: delete own" on public.vault for delete to authenticated using ((select auth.uid()) = user_id);

-- 로그인하지 않은 방문자(anon)는 아무것도 못 하게 권한 자체를 뺍니다.
revoke all on public.vault from anon;
grant select, insert, update, delete on public.vault to authenticated;
