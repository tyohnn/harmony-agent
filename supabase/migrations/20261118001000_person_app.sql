-- 사람이 추가한 앱(2026-11-18, docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md).
-- 앱은 사람마다 추가하고, 턴은 실행 주체(packages/agents 의 runnerOf)가 추가한 앱과 그 사람의 연결로 실행된다.
--
-- person_app    (조직, 사람, 앱 번호)마다 한 줄. 검사를 지난 매니페스트와 출처(source)를 그대로 두고, 처음 추가한 때와 고친 때를 적는다
--
-- ⚠ 옛 표 os.app_installation 은 지우지 않는다. 조직 앱의 등록 줄(출처 org)은 그대로 그 표에 두고, 조직이 설치하던 나머지 줄은 새 코드가 읽지 않는다.
--   옮길 데이터는 없다(사람이 확인했다). 옛 줄을 지우는 일은 다음 마이그레이션의 몫이다(.claude/rules/database.md 의 두 번에 나누기).
-- ⚠ (tenant_id, user_id) 는 os.member 를 가리킨다. 구성원을 빼도 os.member 의 행은 남으므로(removed_at) 줄도 남고, 뺀 사람에게 새로 적지 않는 일은 질의가 한다.
-- ⚠ app_id 는 os.app_installation 의 외래 키가 아니다. 조직 앱을 추가한 줄도 등록 줄을 가리키기만 하고, 커널이 읽을 때 등록 줄로 바꿔 싣는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.person_app
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    user_id uuid not null,
    app_id text not null,
    manifest jsonb not null,
    source jsonb,
    installed_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, user_id, app_id),
    foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade,
    check (manifest ->> 'id' = app_id)
);

create index person_app_app_idx on os.person_app (tenant_id, app_id);

alter table os.person_app enable row level security;
revoke all on os.person_app from anon, authenticated;
grant select, insert, update, delete on os.person_app to service_role;
create policy person_app_deny_all on os.person_app as restrictive for all to public using (false) with check (false);
