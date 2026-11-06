-- 붙이기와 독립 스킬(2026-11-06, docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md).
-- 조직에 설치한 앱과 독립 스킬을 팀 · 프로젝트 · 배포에 붙이고, 세션은 그 자리에 붙은 것의 합을 싣는다.
--
-- org_skill            조직의 독립 스킬. 이름은 조직 안에서 하나이고, 보관한 뒤에도 쓰인 것으로 본다
-- org_skill_version    스킬의 판. 번호는 제안도 받아 1 부터 차례로 붙는다. 사람이 올린 판은 곧바로 승인한 판이고 에이전트가 올린 판은 제안이다
-- attachment           붙인 줄. 자리(팀 · 프로젝트 · 배포 가운데 하나)와 붙인 것(앱 · 스킬 가운데 하나)마다 하나
--
-- ⚠ 붙인 줄은 외래 키로 자리와 붙인 것을 가리키고 모두 `on delete cascade` 다. 앱의 설치를 지우면 그 앱에 붙인 줄이 사라진다. 스킬을 보관하는 쪽은
--    표가 아니라 연산이 줄을 지운다(보관은 행을 지우지 않는다).
-- ⚠ 자리와 붙인 것은 칸 하나씩만 채운다. 열쇠(target_key · item_key)는 칸에서 만든 생성 칸이고, 앱의 도메인 열쇠(attachmentKey)와 같은 모양이다.
-- ⚠ 마이그레이션 시점에 있던 배포에는 설치한 앱을 모두 붙인다(attached_by 가 빈 줄). 붙이기를 싣는 배선이 들어와도 지금의 배포가 앱을 잃지 않게 한다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.org_skill
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null check (name ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(name) <= 64),
    created_by uuid not null,
    created_at timestamptz not null,
    archived boolean not null default false,
    unique (id, tenant_id),
    unique (tenant_id, name),
    foreign key (tenant_id, created_by) references os.member (tenant_id, user_id)
);

create table os.org_skill_version
(
    skill_id uuid not null,
    tenant_id uuid not null,
    version integer not null check (version >= 1),
    content text not null,
    description text not null,
    status text not null check (status in ('approved', 'proposed', 'rejected')),
    author_user_id uuid,
    author_instance_id uuid,
    authored_at timestamptz not null,
    decided_by uuid,
    decided_at timestamptz,
    primary key (skill_id, version),
    foreign key (skill_id, tenant_id) references os.org_skill (id, tenant_id) on delete cascade,
    check (num_nonnulls(author_user_id, author_instance_id) = 1),
    -- 제안만 아직 정하지 않은 판이다
    check ((status = 'proposed') = (decided_at is null)),
    check ((decided_at is null) = (decided_by is null))
);

create table os.attachment
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    team_id uuid,
    project_id uuid,
    instance_id uuid,
    app_id text,
    skill_id uuid,
    attached_by uuid,
    attached_at timestamptz not null,
    target_key text generated always as (
        case
            when team_id is not null then 'team:' || team_id::text
            when project_id is not null then 'project:' || project_id::text
            else 'agent:' || instance_id::text
        end
    ) stored,
    item_key text generated always as (
        case
            when app_id is not null then 'app:' || app_id
            else 'skill:' || skill_id::text
        end
    ) stored,
    primary key (tenant_id, target_key, item_key),
    check (num_nonnulls(team_id, project_id, instance_id) = 1),
    check (num_nonnulls(app_id, skill_id) = 1),
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade,
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade,
    foreign key (tenant_id, app_id) references os.app_installation (tenant_id, app_id) on delete cascade,
    foreign key (skill_id, tenant_id) references os.org_skill (id, tenant_id) on delete cascade,
    foreign key (tenant_id, attached_by) references os.member (tenant_id, user_id)
);

insert into os.attachment (tenant_id, instance_id, app_id, attached_at)
select instance.tenant_id, instance.id, installation.app_id, now()
from os.instance instance
join os.app_installation installation on installation.tenant_id = instance.tenant_id;

alter table os.org_skill enable row level security;
alter table os.org_skill_version enable row level security;
alter table os.attachment enable row level security;
revoke all on os.org_skill, os.org_skill_version, os.attachment from anon, authenticated;
grant select, insert, update, delete on os.org_skill, os.org_skill_version, os.attachment to service_role;
create policy org_skill_deny_all on os.org_skill as restrictive for all to public using (false) with check (false);
create policy org_skill_version_deny_all on os.org_skill_version as restrictive for all to public using (false) with check (false);
create policy attachment_deny_all on os.attachment as restrictive for all to public using (false) with check (false);
