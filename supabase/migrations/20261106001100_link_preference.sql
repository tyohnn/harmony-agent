-- 드라이브 링크의 「항상 이 앱으로 열기」(2026-11-06, docs/decisions/2026-11-06-드라이브의-링크는-앱의-화면으로-열고-앱이-없으면-창-안에서-연다.md).
-- 드라이브의 링크(.link 파일)를 열 수 있는 앱이 여럿이면 사람이 처음에 하나를 고르고, 고른 것을 사람마다 기억한다.
--
-- link_preference    조직 하나 · 사람 하나 · 열쇠(주소의 호스트, 기본이 아닌 포트를 붙인 소문자) 하나에 한 줄. 고른 앱의 번호를 든다
--
-- ⚠ 사람은 그 조직의 사람이다(외래 키 (tenant_id, user_id) → os.member). 조직을 지우면 함께 지워진다.
-- ⚠ app_id 는 os.app_installation 의 외래 키가 아니다. 앱을 지우거나 drive.open 동의를 거두면 줄은 남지만, 서버가 열 때마다 열 수 있는 앱을 다시
--    셈하므로 그 앱은 고르지 않고 사람에게 다시 묻는다(packages/apps 의 chooseOpener). app_grant · app_credential 과 같은 까닭이다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.link_preference
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    user_id uuid not null,
    key text not null check (key <> ''),
    app_id text not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, user_id, key),
    foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade
);

alter table os.link_preference enable row level security;
revoke all on os.link_preference from anon, authenticated;
grant select, insert, update, delete on os.link_preference to service_role;
create policy link_preference_deny_all on os.link_preference as restrictive for all to public using (false) with check (false);
