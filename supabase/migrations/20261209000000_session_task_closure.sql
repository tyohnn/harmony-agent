-- 세션이 작업과 끝남을 든다(2026-12-09, 채널 스레드의 뿌리 메시지 층을 걷는 첫걸음 PR-A).
-- 지금은 작업이 스레드(뿌리 메시지)를 가리키고(os.task.thread_id), 끝남은 뿌리 메시지마다(os.thread_closure)다. 이 칸들로 옮겨 세션 하나가 일 하나를 든다.
--
-- session.task_id       그 세션이 일하는 작업. 같은 조직 · 같은 프로젝트의 작업이다(외래 키). 작업을 지우면 칸만 빈다
-- session.closed_*      세션이 끝난 때 · 끝낸 이(사람이나 고용한 에이전트, 많아야 하나) · 결과(300자, THREAD_RESULT_LIMIT 와 짝). 다시 열면 모두 비운다
--
-- ⚠ 한 작업에 같은 고용한 에이전트의 세션은 하나다(INV-AGENT-02). 다시 담당해도 제 세션을 다시 실행하지 않는 규칙이 이 색인에 기댄다.
-- ⚠ 이 PR 은 칸만 더하고 커널은 옛 칸과 새 칸에 함께 쓴다. 옛 칸 · 표(session.thread_id · os.thread_closure · task.thread_id)는 PR-C 가 지운다.
-- ⚠ RLS 는 표가 그대로라 바뀌지 않는다(os.session 의 session_deny_all).

alter table os.session
    add column task_id uuid,
    add column closed_at timestamptz,
    add column closed_by_user_id uuid,
    add column closed_by_agent_instance_id uuid,
    add column closed_result text,
    add constraint session_closed_result_check check (length(closed_result) <= 300),
    add constraint session_closed_check check (
        (closed_at is null) = (closed_result is null)
        and (closed_at is not null or num_nonnulls(closed_by_user_id, closed_by_agent_instance_id) = 0)
        and num_nonnulls(closed_by_user_id, closed_by_agent_instance_id) <= 1
    ),
    add constraint session_task_fkey foreign key (task_id, tenant_id, project_id) references os.task (id, tenant_id, project_id) on delete set null (task_id),
    add constraint session_closed_by_user_fkey foreign key (tenant_id, closed_by_user_id) references os.member (tenant_id, user_id) on delete set null (closed_by_user_id),
    add constraint session_closed_by_agent_instance_fkey foreign key (closed_by_agent_instance_id, tenant_id) references os.agent_instance (id, tenant_id) on delete set null (closed_by_agent_instance_id);

create unique index session_task_agent_instance on os.session (task_id, agent_instance_id) where task_id is not null and agent_instance_id is not null;
