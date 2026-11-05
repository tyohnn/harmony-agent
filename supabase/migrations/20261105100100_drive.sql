-- 10단계: 조직 드라이브. 조직마다 드라이브가 하나 있고, 그 안이 권한으로 나뉜 공간이다
-- (docs/decisions/2026-11-05-앱의-데이터와-에이전트의-컴퓨터와-프로젝트-드라이브의-모양.md 3 · 4번,
--  docs/decisions/2026-11-05-팀-프로젝트-드라이브-v0-의-표.md)
--
-- drive_space        공간. 조직의 공용 공간 하나(kind = 'org'), 팀마다 하나('team'), 프로젝트마다 하나('project')
-- drive_file         공간의 지금 파일. 지운 파일은 행이 없다
-- drive_file_version 파일의 불변 판. 판 번호는 경로마다 1 부터 오르고, 지운 것도 판 하나다. 누가 썼는지(세션 · 사람 · 앱)를 적는다
--
-- ⚠ 프로젝트 공간은 팀 공간 아래가 아니라 조직 드라이브 바로 아래에 있다. 프로젝트 하나에 여러 팀이 참여하기 때문이다.
-- ⚠ 누가 어느 공간을 읽고 쓰는지는 서버(packages/agents 의 canRead · canWrite)가 판정한다. RLS 는 모두 거절이다.
-- ⚠ 공간은 처음 쓸 때 선다. 9단계까지의 프로젝트와 이미 있던 조직에 공간을 미리 채워 넣지 않는다.
-- ⚠ v0 은 내용을 글로 표에 둔다(파일 하나 1MB). 그림 · PDF 같은 큰 결과물은 객체 저장소로 옮기고 표에는 판만 남긴다.

create table os.drive_space
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    kind text not null check (kind in ('org', 'team', 'project')),
    team_id uuid,
    project_id uuid,
    created_at timestamptz not null,
    unique (id, tenant_id),
    check (
        (kind = 'org' and team_id is null and project_id is null)
        or (kind = 'team' and team_id is not null and project_id is null)
        or (kind = 'project' and project_id is not null and team_id is null)
    ),
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade,
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade
);

create unique index drive_space_org on os.drive_space (tenant_id) where kind = 'org';
create unique index drive_space_team on os.drive_space (team_id) where kind = 'team';
create unique index drive_space_project on os.drive_space (project_id) where kind = 'project';

create table os.drive_file
(
    space_id uuid not null,
    tenant_id uuid not null,
    path text not null check (path <> '' and path !~ '(^/|/$|(^|/)\.{1,2}(/|$)|//)'),
    content text not null check (octet_length(content) <= 1048576),
    version integer not null check (version >= 1),
    author jsonb not null,
    updated_at timestamptz not null,
    primary key (space_id, path),
    foreign key (space_id, tenant_id) references os.drive_space (id, tenant_id) on delete cascade
);

create table os.drive_file_version
(
    id uuid primary key,
    space_id uuid not null,
    tenant_id uuid not null,
    path text not null,
    version integer not null check (version >= 1),
    operation text not null check (operation in ('created', 'modified', 'deleted')),
    content text,
    author jsonb not null,
    created_at timestamptz not null,
    unique (space_id, path, version),
    foreign key (space_id, tenant_id) references os.drive_space (id, tenant_id) on delete cascade
);

create trigger drive_file_version_append_only before update on os.drive_file_version for each row execute function os.append_only();

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['drive_space', 'drive_file', 'drive_file_version']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
