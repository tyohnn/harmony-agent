-- 12단계(조직 레일 · 로그인). 사람과 조직을 잇는 읽기와 로컬 어댑터의 계정.
--
-- local_account   로컬 어댑터의 계정. 도커 없이 도는 로컬에서만 쓴다. 이메일 하나에 하나이고 비밀번호는 scrypt 해시로만 둔다
-- session         세션을 연 사람(opened_by)을 더한다. 사람 없이 연 세션(일정 · 웹훅 · 앱 이벤트)과 12단계 전의 세션은 비어 있다
-- member          사람 하나의 소속을 찾는 색인을 더한다(조직 레일)
--
-- ⚠ 배포는 Supabase Auth 의 사람을 쓴다. member.user_id 가 auth.users.id 이고 local_account 는 비어 있다. 그래서 user_id 는 어느 쪽에도
--   외래 키를 걸지 않는다.
-- ⚠ opened_by 는 member 를 가리키지 않는다. 그 조직에서 빠진 사람이 연 세션도 지우지 않고 남긴다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.local_account
(
    user_id uuid primary key,
    email text not null unique check (email = lower(btrim(email)) and email <> ''),
    name text not null,
    password_hash text not null check (password_hash like 'scrypt$%'),
    created_at timestamptz not null
);

alter table os.local_account enable row level security;
revoke all on os.local_account from anon, authenticated;
grant select, insert, update, delete on os.local_account to service_role;
create policy local_account_deny_all on os.local_account as restrictive for all to public using (false) with check (false);

alter table os.session add column opened_by uuid;

create index member_user on os.member (user_id);
