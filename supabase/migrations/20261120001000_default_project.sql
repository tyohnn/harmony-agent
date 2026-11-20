-- 사람마다 하나인 기본 프로젝트(2026-11-20, docs/decisions/2026-11-20-팀을-걷고-사람마다-기본-프로젝트를-둔다.md).
-- 「전체」 팀 채널이 하던 일(하모니와 이야기하는 자리)을 기본 프로젝트가 맡는다. 조직을 세우거나 조직에 들어온 사람에게 커널이 하나 세운다.
--
-- project.is_default    그 사람의 기본 프로젝트면 true. (tenant_id, created_by) 마다 하나다(project_default_unique)
--
-- ⚠ 기본 프로젝트는 지우거나 보관하지 못한다(project_default_guard). 하모니와 이야기할 자리가 늘 남게 한다. 조직을 지울 때의 연쇄만 지난다.
--    기본 프로젝트인지와 만든 사람도 바꾸지 못하고, 기본이 아닌 프로젝트를 기본으로 바꾸지도 못한다. 기본 프로젝트는 처음부터 기본으로 넣는다.
-- ⚠ 이미 있는 사람의 기본 프로젝트는 os.fill_default_projects() 가 채운다. 코디네이터는 그 조직의 하모니(운영이 관리하는 에이전트 정의
--    `metadata."os.managed" = 'harmony'` 를 가리키는 보관하지 않은 고용한 에이전트)라 하모니가 아직 없는 조직은 건너뛴다. 그런 조직은 서버가 뜰 때
--    커널(packages/kernel 의 ensureHarmonyAndDefaultProjects → ensureDefaultProjects)이 하모니를 고용하며 함께 채운다. 다시 호출해도 둘째가 서지 않는다.
-- ⚠ 기본 프로젝트는 비공개라 그 사람을 구성원(project_invitee)으로 함께 넣는다. 커널의 openProject 가 연 사람을 초대하는 것과 같다.
-- ⚠ 이름 「기본 프로젝트」 · 비공개 · 고정은 커널이 세우는 값(packages/agents 의 default-project.ts 의 DEFAULT_PROJECT_NAME)과 짝이다.
-- ⚠ 팀의 표와 칸(team · team_member · project_team · project.origin_team_id · 템플릿 표)은 이번에 지우지 않는다. 코드가 더 읽고 쓰지 않게 한 뒤
--    다음 마이그레이션이 지운다(.claude/rules/database.md 의 두 번 나누기).
-- ⚠ 다만 팀 채널의 세션(머리의 채널이 `team:` 이거나 뿌리가 팀 채널의 메시지)은 이번에 지운다(os.drop_team_channel_sessions, 보안 리뷰 2026-11-20).
--    코드는 팀 채널을 읽지 않아 그 세션을 채널도 연 사람도 없는 세션으로 읽게 되고, 그러면 조직의 누구나 보는 청중이 되어 옛 비공개 팀 채널의 대화가
--    조직 전체에 열린다. 지금 쓰는 사람이 없어 옮기지 않고 지운다(사람의 결정). 이벤트 · 대화 기록 · 턴 · 댓글은 외래 키의 cascade 로 함께 지워진다.
--    커널도 겹으로 그런 세션을 닫는다(packages/kernel 의 access.ts 의 seatOf).
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002). 함수는 anon · authenticated 가 호출하지 못한다.

alter table os.project add column is_default boolean not null default false;

create unique index project_default_unique on os.project (tenant_id, created_by) where is_default;

-- 기본 프로젝트를 지우거나, 기본인지와 만든 사람 · 조직을 바꾸지 못한다. 조직을 지울 때의 연쇄는 조직 행이 먼저 지워져 지난다
create function os.project_default_guard() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    if tg_op = 'UPDATE' then
        if new.is_default is distinct from old.is_default
            or (old.is_default and (new.created_by is distinct from old.created_by or new.tenant_id is distinct from old.tenant_id)) then
            raise exception '기본 프로젝트인지와 그 사람은 바꾸지 못해요';
        end if;

        return new;
    end if;

    if old.is_default and exists (select 1 from os.tenant where id = old.tenant_id) then
        raise exception '기본 프로젝트는 지우지 못해요';
    end if;

    return old;
end;
$$;

create trigger project_default_guard before update or delete on os.project for each row execute function os.project_default_guard();

-- 조직의 사람 가운데 기본 프로젝트가 없는 사람에게 하나씩 세운다. 하모니가 없는 조직은 건너뛴다. 세운 수를 돌려준다
create function os.fill_default_projects() returns integer
    language plpgsql
    set search_path = ''
as
$$
declare
    filled integer;
begin
    with harmony as (
        select distinct on (i.tenant_id) i.tenant_id, i.id
        from os.agent_instance i
        join os.agent a on a.id = i.agent_id and a.tenant_id = i.tenant_id
        join os.agent_version v on v.agent_id = a.id and v.version = a.version
        where i.status <> 'archived' and not a.archived and v.config -> 'metadata' ->> 'os.managed' = 'harmony'
        order by i.tenant_id, i.hired_at, i.id
    ),
    missing as (
        select m.tenant_id, m.user_id, h.id as harmony_id, gen_random_uuid() as project_id
        from os.member m
        join harmony h on h.tenant_id = m.tenant_id
        where m.removed_at is null
          and not exists (select 1 from os.project p where p.tenant_id = m.tenant_id and p.created_by = m.user_id and p.is_default)
    ),
    made as (
        insert into os.project (id, tenant_id, name, pinned, created_at, coordinator_agent_instance_id, visibility, created_by, is_default)
        select project_id, tenant_id, '기본 프로젝트', true, now(), harmony_id, 'private', user_id, true
        from missing
        on conflict do nothing
        returning id, tenant_id
    ),
    invited as (
        insert into os.project_invitee (project_id, tenant_id, user_id, agent_instance_id, invited_at)
        select m.project_id, m.tenant_id, m.user_id, null, now()
        from missing m
        join made on made.id = m.project_id
        on conflict do nothing
        returning project_id
    ),
    spaces as (
        insert into os.drive_space (id, tenant_id, kind, project_id, created_at)
        select gen_random_uuid(), tenant_id, 'project', id, now()
        from made
        on conflict do nothing
        returning id
    )
    select count(*) into filled from made;

    return filled;
end;
$$;

revoke all on function os.fill_default_projects() from public, anon, authenticated;

select os.fill_default_projects();

-- 걷은 팀 채널의 세션을 지운다. 지운 수를 돌려준다. 다시 호출하면 0 이다
create function os.drop_team_channel_sessions() returns integer
    language plpgsql
    set search_path = ''
as
$$
declare
    dropped integer;
begin
    delete from os.session s
    where s.header -> 'channel' ->> 'key' like 'team:%'
       or exists (select 1 from os.channel_message m where m.tenant_id = s.tenant_id and m.id = s.thread_id and m.team_id is not null);

    get diagnostics dropped = row_count;

    return dropped;
end;
$$;

revoke all on function os.drop_team_channel_sessions() from public, anon, authenticated;

select os.drop_team_channel_sessions();
