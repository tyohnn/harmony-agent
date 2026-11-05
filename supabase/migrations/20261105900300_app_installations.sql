-- 설치한 앱을 장부로. 12단계까지 설치한 앱은 조직마다 파일 하나(.sessions/apps.json · apps.<조직>.json)였고, 배포한 창(Vercel)의 함수는 파일을
-- 남기지 않아 설치가 사라졌다.
--
-- app_installation    테넌트 하나 · 앱 번호 하나에 한 줄. 검사를 지난 매니페스트를 그대로 두고, 처음 설치한 때와 고친 때를 적는다
--
-- ⚠ 지난 파일은 커널이 처음 읽을 때 이 표로 옮긴다(packages/kernel/src/apps.ts). 원격에는 그 파일이 없어서 옮길 것도 없다.
-- ⚠ app_grant · app_credential · app_subscription · app_wake 의 app_id 는 이 표의 외래 키가 아니다. 이 마이그레이션 전에 적힌 줄은 가리킬 설치가
--   표에 없고(파일에 있었다), 앱을 지울 때는 커널이 구독을 끊고 동의와 금고의 줄을 먼저 지운다. app_call 은 앱을 지워도 남는다.
-- ⚠ 매니페스트의 앱 번호는 app_id 와 같아야 한다(검사). 번호의 꼴은 커널이 매니페스트를 읽을 때 이미 재었다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.app_installation
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    manifest jsonb not null,
    installed_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, app_id),
    check (manifest ->> 'id' = app_id)
);

alter table os.app_installation enable row level security;
revoke all on os.app_installation from anon, authenticated;
grant select, insert, update, delete on os.app_installation to service_role;
create policy app_installation_deny_all on os.app_installation as restrictive for all to public using (false) with check (false);
