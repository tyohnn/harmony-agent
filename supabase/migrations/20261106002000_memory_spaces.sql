-- 메모리는 드라이브 공간의 memory/ 폴더다(2026-11-06, 사람의 결정).
-- docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md
--
-- drive_space.kind            'agent'(배포마다 하나) · 'dm'(사람 × 배포마다 하나)을 더한다
-- drive_space.instance_id     에이전트 · DM 공간의 배포
-- drive_space.user_id         DM 공간의 사람
-- drive_file.meta             memory/*.md 의 frontmatter 에서 읽은 name · description. null 은 아직 읽지 않은 것이다
--
-- ⚠ 누가 그 공간을 읽고 쓰는지는 서버(packages/agents 의 canRead · canWrite)가 판정한다. 표는 참조와 꼴만 지킨다.
-- ⚠ 옛 기억의 표(os.memory · os.memory_version)는 지우지 않는다. 쓰지 않을 뿐이고, 지우기는 다음 마이그레이션의 일이다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

alter table os.drive_space
    add column instance_id uuid,
    add column user_id uuid,
    drop constraint drive_space_kind_check,
    add constraint drive_space_kind_check check (kind in ('org', 'team', 'project', 'agent', 'dm')),
    drop constraint drive_space_check,
    add constraint drive_space_check check (
        (kind = 'org' and team_id is null and project_id is null and instance_id is null and user_id is null)
        or (kind = 'team' and team_id is not null and project_id is null and instance_id is null and user_id is null)
        or (kind = 'project' and project_id is not null and team_id is null and instance_id is null and user_id is null)
        or (kind = 'agent' and instance_id is not null and team_id is null and project_id is null and user_id is null)
        or (kind = 'dm' and instance_id is not null and user_id is not null and team_id is null and project_id is null)
    ),
    add constraint drive_space_instance_fkey foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade,
    add constraint drive_space_user_fkey foreign key (tenant_id, user_id) references os.member (tenant_id, user_id) on delete cascade;

create unique index drive_space_agent on os.drive_space (instance_id) where kind = 'agent';
create unique index drive_space_dm on os.drive_space (instance_id, user_id) where kind = 'dm';

alter table os.drive_file add column meta jsonb check (meta is null or jsonb_typeof(meta) = 'object');
