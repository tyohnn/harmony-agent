-- 프로젝트의 워크플로(2026-11-26, docs/decisions/2026-11-26-코드로-짠-워크플로.md).
-- 에이전트가 SDK 로 짠 코드 한 벌이 버전이고, 실행은 시작할 때의 버전을 고정해 그 코드로 끝까지 돈다.
--
-- workflow            프로젝트의 워크플로 하나. 같은 프로젝트에서 이름(defineWorkflow 의 name)이 같으면 같은 워크플로다
--   version           지금 버전. 새 실행은 이 버전으로 돈다. 다시 올리면 하나 늘고 켜진다
--   enabled           꺼 둔 워크플로는 새 실행을 열지 않는다(실행을 여는 insert 가 같은 문장에서 본다). 이미 도는 실행은 그대로 둔다
-- workflow_version    올린 코드 한 벌. 고치지 않고 쌓기만 한다
--   triggers · apps   올릴 때 코드에서 읽은 트리거와 코드가 부르는 앱. 코드를 다시 돌리지 않고 일정을 걸고 화면에 보인다. apps 는 권한이 아니다(실행기가 단계마다 다시 판정한다)
--   deployed_by       올린 턴을 시작한 사람. 사람이 없는 턴이면 비운다
-- workflow_run        실행 한 줄. 버전은 시작할 때 고정한다
--   started_by        manual · schedule · webhook · app_event. 코드의 짝은 packages/agents 의 workflow-record.ts 의 WORKFLOW_RUN_STARTERS 다
--   status            running · done · failed. 코드의 짝은 WORKFLOW_RUN_STATUSES 다. 기다리는 동안도 running 이다
-- workflow_step       실행의 단계. 자리(idx)마다 한 번만 붙고(기본 키), 끝난 실행에는 붙지 않는다(workflow_step_open)
--
-- ⚠ 줄은 그 조직의 프로젝트를 가리킨다. 외래 키가 (id, tenant_id) 쌍을 가리켜 다른 조직의 프로젝트 · 워크플로 · 실행을 가리키지 못한다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.workflow
(
    id uuid primary key,
    tenant_id uuid not null,
    project_id uuid not null,
    name text not null check (char_length(name) between 1 and 100),
    version integer not null check (version >= 1),
    enabled boolean not null default true,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (id, tenant_id),
    unique (tenant_id, project_id, name),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade
);

create table os.workflow_version
(
    workflow_id uuid not null,
    tenant_id uuid not null,
    version integer not null check (version >= 1),
    source text not null check (octet_length(source) <= 65536),
    triggers jsonb not null check (jsonb_typeof(triggers) = 'array'),
    apps jsonb not null check (jsonb_typeof(apps) = 'array'),
    deployed_by text,
    created_at timestamptz not null,
    primary key (workflow_id, version),
    foreign key (workflow_id, tenant_id) references os.workflow (id, tenant_id) on delete cascade
);

create table os.workflow_run
(
    id uuid primary key,
    tenant_id uuid not null,
    workflow_id uuid not null,
    version integer not null,
    started_by text not null check (started_by in ('manual', 'schedule', 'webhook', 'app_event')),
    input jsonb not null,
    status text not null check (status in ('running', 'done', 'failed')),
    started_at timestamptz not null,
    ended_at timestamptz,
    result jsonb,
    error jsonb,
    unique (id, tenant_id),
    foreign key (workflow_id, tenant_id) references os.workflow (id, tenant_id) on delete cascade,
    foreign key (workflow_id, version) references os.workflow_version (workflow_id, version),
    check ((status = 'running') = (ended_at is null)),
    check (status = 'done' or result is null),
    check ((status = 'failed') = (error is not null))
);

create index workflow_run_recent on os.workflow_run (tenant_id, workflow_id, started_at desc);

create table os.workflow_step
(
    run_id uuid not null,
    tenant_id uuid not null,
    idx integer not null check (idx >= 0),
    node jsonb not null,
    outcome jsonb not null,
    at timestamptz not null,
    primary key (run_id, idx),
    foreign key (run_id, tenant_id) references os.workflow_run (id, tenant_id) on delete cascade
);

-- ⚠ 끝난 실행에는 단계가 붙지 않는다. 실행 줄을 잡고 보아, 닫는 쪽과 붙이는 쪽이 겹쳐도 닫은 뒤의 단계는 들어오지 않는다
create function os.workflow_step_open() returns trigger
    language plpgsql
    set search_path = ''
as
$$
begin
    perform 1 from os.workflow_run r where r.id = new.run_id and r.tenant_id = new.tenant_id and r.status = 'running' for share;
    if not found then
        raise exception 'workflow run % is not running', new.run_id using errcode = 'check_violation';
    end if;
    return new;
end;
$$;

create trigger workflow_step_open
    before insert on os.workflow_step
    for each row execute function os.workflow_step_open();

revoke all on function os.workflow_step_open() from public, anon, authenticated;

do
$$
declare
    t text;
begin
    foreach t in array array['workflow', 'workflow_version', 'workflow_run', 'workflow_step']
    loop
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('alter table os.%I enable row level security', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
