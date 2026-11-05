-- 10단계: 조직의 사람 · 팀 · 프로젝트에 참여한 팀과 초대
-- (docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md 4번,
--  docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md)
--
-- member          조직의 사람. 이름 칸을 더한다
-- team            팀. 팀장 에이전트 하나(lead_instance_id)를 둔다
-- team_member     팀원. 사람(user_id)이거나 고용한 에이전트(instance_id) 가운데 하나다
-- project_team    프로젝트에 참여한 팀. 팀과 프로젝트는 여럿 대 여럿이고, ordinal 이 차례다(연 팀이 맨 앞)
-- project_invitee 프로젝트에 따로 초대한 사람이나 에이전트
-- project         연 팀(origin_team_id)과 진행 담당(coordinator_user_id · coordinator_instance_id)을 더한다
--
-- ⚠ 9단계까지의 프로젝트는 새 칸이 비고 새 표에 행이 없을 뿐 그대로 돈다. 채워 넣지 않는다.
-- ⚠ 사람이나 에이전트를 가리키는 자리는 두 칸 가운데 하나만 채운다(num_nonnulls). 두 칸 모두 같은 테넌트의 행을 가리킨다.
-- ⚠ 팀장 칸은 그 팀의 에이전트 팀원 행을 가리킨다. 팀원에서 빠지면 팀장 칸이 비고(on delete set null), 팀원이 아니면 팀장이 되지 못한다.
-- ⚠ RLS 는 앞 표들처럼 모두 거절이다(20261104000002_rls_deny_all.sql). 표는 서버만 읽고 쓰며, 테넌트로 좁히는 일은 장부의 질의가 한다.

alter table os.member add column name text;

create table os.team
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null check (name <> ''),
    lead_instance_id uuid,
    created_at timestamptz not null,
    unique (id, tenant_id)
);

create table os.team_member
(
    team_id uuid not null,
    tenant_id uuid not null,
    user_id uuid,
    instance_id uuid,
    joined_at timestamptz not null,
    check (num_nonnulls(user_id, instance_id) = 1),
    unique (team_id, user_id),
    unique (team_id, instance_id),
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade,
    foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade,
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

create index team_member_user on os.team_member (tenant_id, user_id);
create index team_member_instance on os.team_member (instance_id);

alter table os.team
    add foreign key (id, lead_instance_id) references os.team_member (team_id, instance_id) on delete set null (lead_instance_id);

alter table os.project
    add column origin_team_id uuid,
    add column coordinator_user_id uuid,
    add column coordinator_instance_id uuid,
    add check (num_nonnulls(coordinator_user_id, coordinator_instance_id) <= 1),
    add foreign key (origin_team_id, tenant_id) references os.team (id, tenant_id) on delete set null (origin_team_id),
    add foreign key (tenant_id, coordinator_user_id) references os.member (tenant_id, user_id) on delete set null (coordinator_user_id),
    add foreign key (coordinator_instance_id, tenant_id) references os.instance (id, tenant_id) on delete set null (coordinator_instance_id);

create table os.project_team
(
    project_id uuid not null,
    team_id uuid not null,
    tenant_id uuid not null,
    ordinal integer not null check (ordinal >= 0),
    joined_at timestamptz not null,
    primary key (project_id, team_id),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade
);

create index project_team_team on os.project_team (team_id);

create table os.project_invitee
(
    project_id uuid not null,
    tenant_id uuid not null,
    user_id uuid,
    instance_id uuid,
    invited_at timestamptz not null,
    check (num_nonnulls(user_id, instance_id) = 1),
    unique (project_id, user_id),
    unique (project_id, instance_id),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade,
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['team', 'team_member', 'project_team', 'project_invitee']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
