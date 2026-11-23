-- 프로젝트의 계획 줄(os.plan_item)을 프로젝트 보드의 뿌리 작업(os.task)으로 옮긴다(2026-11-23, docs/research/프로젝트-보드-계획.md 2단계).
--
-- ⚠ 상태는 pending → 할 일(todo), in_progress → 진행 중과 맡은 이를 담당자로, completed → 완료(done)다. 맡은 이 없이 in_progress 이던 줄은
--   담당자 없는 진행 중이 될 수 없어(task_assignee_check) 할 일로 옮긴다. 끝난 줄은 맡은 이가 있으면 그 담당자를 남긴다.
-- ⚠ 작업의 번호는 계획 줄의 번호 그대로다. 다시 실행해도 같은 번호의 작업이 있으면 건너뛴다(on conflict do nothing).
-- ⚠ 프로젝트 채널의 줄(project_id 가 있는 줄)만 옮긴다. 팀의 줄은 2026-11-20 에 걷었다.
-- ⚠ 깊이 1 · 브리프 없음 · 버전 1 · 만든 이는 그 줄을 마지막으로 고친 이다.
-- ⚠ 작업 스레드는 계획이 짝지은 스레드가 같은 조직 · 같은 프로젝트의 채널 메시지일 때만 옮기고 그 밖은 비운다(보안 리뷰 2026-11-23). 한 스레드를 가리키는 줄이
--   여럿이면 먼저 만든 줄(만든 때 → 번호 차례) 하나만 남긴다. 작업 스레드가 남의 스레드를 가리키면 그 작업이 그 스레드의 세션을 실행하고 닫는다.
-- ⚠ 같은 규칙을 파일 DB 는 packages/agents/src/plan-legacy.ts(withPlanTasks)가 열 때 따른다. 한쪽을 고치면 다른 쪽도 고친다.
-- ⚠ 표 os.plan_item 은 지우지 않는다. 코드가 더 읽고 쓰지 않게 한 이 PR 뒤에 다음 PR 에서 지운다(두 번 나누기, .claude/rules/database.md).

-- 옮기기 시작
insert into os.task
(
    id, tenant_id, project_id, parent_id, depth, title, brief, status,
    assignee_agent_instance_id, thread_id, ordinal, revision,
    created_by_user_id, created_by_agent_instance_id, created_at, updated_at
)
select
    item.id,
    item.tenant_id,
    item.project_id,
    null,
    1,
    item.title,
    '',
    case
        when item.status = 'completed' then 'done'
        when item.status = 'in_progress' and item.owner_agent_instance_id is not null then 'in_progress'
        else 'todo'
    end,
    case
        when item.status = 'completed' then item.owner_agent_instance_id
        when item.status = 'in_progress' then item.owner_agent_instance_id
        else null
    end,
    item.kept_thread_id,
    item.ordinal,
    1,
    item.updated_by_user_id,
    item.updated_by_agent_instance_id,
    item.created_at,
    item.updated_at
from (
    select
        plan.*,
        case
            when plan.thread_id is not null
                and exists (
                    select 1 from os.channel_message root
                    where root.id = plan.thread_id and root.tenant_id = plan.tenant_id and root.project_id = plan.project_id
                )
                and row_number() over (partition by plan.tenant_id, plan.thread_id order by plan.created_at, plan.id) = 1
            then plan.thread_id
        end as kept_thread_id
    from os.plan_item plan
    where plan.project_id is not null
) item
on conflict (id) do nothing;
-- 옮기기 끝
