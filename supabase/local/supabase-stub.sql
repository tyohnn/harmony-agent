-- Supabase 가 아닌 맨 Postgres(로컬 클러스터)에서 마이그레이션을 돌리기 위한 받침. Supabase 에는 이미 있는 것만 흉내 낸다.
--
-- ⚠ Supabase 에는 적용하지 않는다. scripts/db-local.sh 가 마이그레이션보다 먼저 이 파일을 돌린다.
-- ⚠ auth.uid() 는 Supabase 와 같이 요청의 JWT 주장(request.jwt.claims)의 sub 를 읽는다. 테스트는 그 값을 SET 으로 넣는다.

do
$$
begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end;
$$;

create schema if not exists auth;

create or replace function auth.uid() returns uuid
    language sql
    stable
as
$$
    select nullif(current_setting('request.jwt.claims', true)::jsonb ->> 'sub', '')::uuid;
$$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
