-- 조직의 깃허브 앱 설치(2026-11-08). 조직이 깃허브에 우리 GitHub App 을 설치하며 에이전트가 쓸 저장소를 고르고, 환경의 저장소 칸은 이 설치가 닿는 저장소에서만 고른다.
--
-- github_installation    조직마다 한 줄. 깃허브의 설치 번호 · 설치한 깃허브 계정 · 붙인 사람 · 붙인 때.
--
-- ⚠ installation_id 는 조직 사이에 유일하다. 남의 조직이 설치한 번호를 우리 조직에 붙이지 못하게 하는 마지막 자리다(커널은 붙이기 전에 그 설치에 닿는지 되묻는다).
-- ⚠ 설치 토큰은 두지 않는다. 커널이 앱의 비밀 키로 그때그때 받는다.
-- ⚠ installed_by 는 붙인 사람이다. 사람을 뺀 뒤에도 기록은 남아야 해서 외래 키를 걸지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.github_installation
(
    tenant_id uuid primary key references os.tenant (id) on delete cascade,
    installation_id bigint not null unique check (installation_id > 0),
    account text not null check (account <> ''),
    account_type text not null check (account_type in ('User', 'Organization')),
    installed_by uuid,
    installed_at timestamptz not null
);

alter table os.github_installation enable row level security;
revoke all on os.github_installation from anon, authenticated;
grant select, insert, update, delete on os.github_installation to service_role;
create policy github_installation_deny_all on os.github_installation as restrictive for all to public using (false) with check (false);
