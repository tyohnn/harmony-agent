-- 채널의 계획과 세션을 잇는 예약(2026-11-06, docs/decisions/2026-11-06-내장-도구를-다시-정의하고-계획과-예약은-장부에-둔다.md).
--
-- plan_item     팀 채널이나 프로젝트 채널의 작업 하나. 상태 · 진행 중의 말 · 맡은 배포 · 짝지은 스레드 · 목록의 차례를 든다
-- session_wake  이 세션을 이어가기로 깨우는 예약 하나. 클로드 코드의 ScheduleWakeup · CronCreate 를 끈 자리다. 한 번이거나 되풀이(cron)다
--
-- ⚠ 작업은 그 채널(team_id · project_id 가운데 하나)이 지워지면 함께 지워진다. 맡은 배포가 지워지면 맡은 칸만 빈다.
-- ⚠ thread_id 는 os.channel_message 의 외래 키가 아니다. 뿌리 메시지 번호를 든 짝일 뿐이고, 스레드가 끝날 때 서버가 그 번호로 작업을 찾는다.
-- ⚠ 고친 이는 사람(updated_by_user_id)이나 배포(updated_by_instance_id) 가운데 하나다. 그 조직의 사람 · 배포인지는 서버가 쓰기 전에 본다.
-- ⚠ 예약은 그 세션이 지워지면 함께 지워진다. 깨우는 쪽이 둘이어도 한 번만 깨우게 서버는 기다리는(pending) 행 가운데 그 때(at)인 것만 고친다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.plan_item
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    team_id uuid,
    project_id uuid,
    title text not null check (title <> '' and length(title) <= 200),
    status text not null check (status in ('pending', 'in_progress', 'completed')),
    active_form text check (active_form is null or length(active_form) <= 200),
    owner_instance_id uuid,
    thread_id uuid,
    ordinal integer not null,
    updated_by_user_id uuid,
    updated_by_instance_id uuid,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    check (num_nonnulls(team_id, project_id) = 1),
    check (num_nonnulls(updated_by_user_id, updated_by_instance_id) = 1),
    foreign key (team_id, tenant_id) references os.team (id, tenant_id) on delete cascade,
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (owner_instance_id, tenant_id) references os.instance (id, tenant_id) on delete set null (owner_instance_id)
);

create index plan_item_team on os.plan_item (tenant_id, team_id, ordinal) where team_id is not null;
create index plan_item_project on os.plan_item (tenant_id, project_id, ordinal) where project_id is not null;
create index plan_item_thread on os.plan_item (tenant_id, thread_id) where thread_id is not null;

create table os.session_wake
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    session_id uuid not null,
    instance_id uuid not null,
    prompt text not null check (prompt <> '' and length(prompt) <= 2000),
    at timestamptz not null,
    cron text,
    timezone text,
    status text not null check (status in ('pending', 'fired', 'cancelled', 'expired')),
    fired integer not null default 0 check (fired >= 0),
    created_at timestamptz not null,
    expires_at timestamptz,
    settled_at timestamptz,
    check ((cron is null) = (timezone is null)),
    check ((status = 'pending') = (settled_at is null)),
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade,
    foreign key (instance_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

create index session_wake_due on os.session_wake (tenant_id, at) where status = 'pending';
create index session_wake_session on os.session_wake (tenant_id, session_id, at);

do $$
declare
    name text;
begin
    foreach name in array array['plan_item', 'session_wake']
    loop
        execute format('alter table os.%I enable row level security', name);
        execute format('revoke all on os.%I from anon, authenticated', name);
        execute format('grant select, insert, update, delete on os.%I to service_role', name);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', name || '_deny_all', name);
    end loop;
end
$$;
