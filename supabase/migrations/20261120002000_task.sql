-- 프로젝트 보드의 작업과 앞선 작업(2026-11-20, docs/research/프로젝트-보드-계획.md 「스키마 초안」).
--
-- task        프로젝트 안의 작업 하나. 부모 · 깊이 · 상태 · 막힘 · 담당자 · 담당 후보 · 결과 · 버전 · 멱등 키를 든다
-- task_need   (작업, 앞선 작업)마다 한 줄. 그 작업은 앞선 작업이 완료되어야 담당할 수 있다
--
-- ⚠ status · block_kind 의 값과 글의 상한은 packages/agents/src/task.ts 의 TASK_STATUSES · BLOCK_KINDS · TASK_TEXT_LIMITS 와 짝이다.
--   깊이는 TASK_LIMITS.depth 와 짝이다. 한쪽을 고치면 다른 쪽도 고친다.
-- ⚠ 멱등 키는 (조직, 프로젝트)마다 하나다. 다른 프로젝트의 같은 키는 다른 작업이고, 같은 키라도 만든 이가 다르면 서버가 처음 작업을 돌려주지 않는다.
-- ⚠ 기다림은 저장하지 않는다. 읽을 때 앞선 작업의 상태로 판정한다. 자식 15 · 프로젝트 300 · 동시 진행 3 · 고리는 서버가 쓰기 전에 도메인으로 본다.
-- ⚠ 부모와 앞선 작업은 (번호, 조직, 프로젝트)로 가리켜 다른 조직 · 다른 프로젝트의 작업을 가리키지 못한다. 작업을 지우면 자식과 앞선 작업의 줄이 함께 지워진다.
-- ⚠ 계획 초안의 *_instance_id 칸은 2026-11-18 의 이름(20261119002000)에 맞춰 *_agent_instance_id 로 쓴다.
-- ⚠ 담당자는 외래 키로 그 조직의 고용한 에이전트만 가리키고, 지우는 것을 막는다(고용한 에이전트는 보관하고 지우지 않는다). 사람과 만든 이는 서버가 쓰기 전에 본다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 읽고 쓴다.

create table os.task
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    project_id uuid not null,
    parent_id uuid,
    depth smallint not null constraint task_depth_check check (depth between 1 and 4),
    title text not null constraint task_title_check check (title <> '' and length(title) <= 200),
    brief text not null default '' constraint task_brief_check check (length(brief) <= 10000),
    status text not null constraint task_status_check check (status in ('todo', 'in_progress', 'blocked', 'done', 'failed', 'canceled')),
    block_kind text constraint task_block_kind_check check (block_kind in ('needs_input', 'awaiting_approval')),
    block_reason text constraint task_block_reason_check check (block_reason <> '' and length(block_reason) <= 2000),
    assignee_user_id uuid,
    assignee_agent_instance_id uuid,
    candidate_agent_instance_id uuid,
    result text constraint task_result_check check (length(result) <= 2000),
    due_at timestamptz,
    thread_id uuid,
    ordinal integer not null,
    revision integer not null default 1 check (revision >= 1),
    idempotency_key text constraint task_idempotency_key_check check (idempotency_key <> '' and length(idempotency_key) <= 200),
    created_by_user_id uuid,
    created_by_agent_instance_id uuid,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    constraint task_root_check check ((parent_id is null) = (depth = 1)),
    constraint task_block_check check ((status = 'blocked') = (block_kind is not null) and (block_kind is null) = (block_reason is null)),
    constraint task_assignee_check check (
        num_nonnulls(assignee_user_id, assignee_agent_instance_id) <= 1
        and (status not in ('in_progress', 'blocked') or num_nonnulls(assignee_user_id, assignee_agent_instance_id) = 1)
        and (status <> 'todo' or num_nonnulls(assignee_user_id, assignee_agent_instance_id) = 0)
    ),
    constraint task_created_by_check check (num_nonnulls(created_by_user_id, created_by_agent_instance_id) = 1),
    unique (id, tenant_id, project_id),
    unique (tenant_id, project_id, idempotency_key),
    foreign key (project_id, tenant_id) references os.project (id, tenant_id) on delete cascade,
    foreign key (parent_id, tenant_id, project_id) references os.task (id, tenant_id, project_id) on delete cascade,
    foreign key (assignee_agent_instance_id, tenant_id) references os.agent_instance (id, tenant_id),
    foreign key (candidate_agent_instance_id, tenant_id) references os.agent_instance (id, tenant_id) on delete set null (candidate_agent_instance_id)
);

-- 보드와 준비된 할 일 고르기가 프로젝트의 작업을 만든 때 차례로 읽는다
create index task_project on os.task (tenant_id, project_id, created_at);
-- 부모를 지울 때 자식을 찾는다
create index task_parent on os.task (parent_id) where parent_id is not null;
create index task_assignee on os.task (tenant_id, assignee_agent_instance_id) where assignee_agent_instance_id is not null;

create table os.task_need
(
    tenant_id uuid not null,
    project_id uuid not null,
    task_id uuid not null,
    needs_task_id uuid not null,
    primary key (task_id, needs_task_id),
    constraint task_need_self_check check (task_id <> needs_task_id),
    foreign key (task_id, tenant_id, project_id) references os.task (id, tenant_id, project_id) on delete cascade,
    foreign key (needs_task_id, tenant_id, project_id) references os.task (id, tenant_id, project_id) on delete cascade
);

-- 앞선 작업을 지울 때 그것을 가리키는 줄을 찾는다
create index task_need_needs on os.task_need (needs_task_id);

do $$
declare
    name text;
begin
    foreach name in array array['task', 'task_need']
    loop
        execute format('alter table os.%I enable row level security', name);
        execute format('revoke all on os.%I from anon, authenticated', name);
        execute format('grant select, insert, update, delete on os.%I to service_role', name);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', name || '_deny_all', name);
    end loop;
end
$$;
