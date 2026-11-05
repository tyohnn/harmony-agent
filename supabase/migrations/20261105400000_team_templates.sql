-- 11단계: 팀 템플릿. 팀을 뽑아 다른 조직에 넣는 단위다
-- (docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md 4번,
--  docs/decisions/2026-11-05-팀-템플릿-v0-의-모양.md)
--
-- template          템플릿. 지금 버전을 든다. 이름과 내용은 버전에 있다(agent 와 같은 모양)
-- template_version  템플릿의 불변 버전. 내용(content)은 packages/agents 의 Template 모양 그대로다
-- team_template     팀이 도는 템플릿. 템플릿을 넣어 만든 팀마다 하나다. 출처 · 채운 값 · 승인자 · 팀원의 배포 · 채운 내용을 둔다
--
-- ⚠ 버전은 덧붙이기만 한다(os.append_only). 넣은 조직은 올리기로 고를 때까지 넣은 버전을 돌린다.
-- ⚠ team_template 의 출처(source_*)는 외래 키가 아니다. 다른 조직의 템플릿일 수 있고, 그 템플릿이 사라져도 팀은 채운 내용(content)으로 돈다.
-- ⚠ 승인자와 팀원의 배포는 jsonb 로 두고, 그 테넌트의 사람 · 배포인지는 장부의 질의가 적을 때 지킨다(packages/store/src/postgres-templates.ts).
-- ⚠ RLS 는 모두 거절이다(20261104000002_rls_deny_all.sql 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.template
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    version integer not null default 1 check (version >= 1),
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.template_version
(
    template_id uuid not null,
    tenant_id uuid not null,
    version integer not null check (version >= 1),
    content jsonb not null,
    created_at timestamptz not null,
    primary key (template_id, version),
    foreign key (template_id, tenant_id) references os.template (id, tenant_id) on delete cascade
);

create trigger template_version_append_only before update on os.template_version for each row execute function os.append_only();

create table os.team_template
(
    team_id uuid primary key,
    tenant_id uuid not null,
    source_tenant_id uuid not null,
    source_template_id uuid not null,
    source_version integer not null check (source_version >= 1),
    variable_values jsonb not null,
    approvers jsonb not null check (jsonb_typeof(approvers) = 'array'),
    members jsonb not null check (jsonb_typeof(members) = 'array'),
    content jsonb not null,
    injected_at timestamptz not null,
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade
);

do
$$
declare
    t text;
begin
    foreach t in array array['template', 'template_version', 'team_template']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
