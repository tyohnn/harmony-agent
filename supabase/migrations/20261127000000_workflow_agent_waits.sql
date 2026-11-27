-- 워크플로의 기다림에 에이전트에게 맡긴 일(ctx.agent)을 더한다(2026-11-27).
-- 노드가 프로젝트의 에이전트에게 스레드를 열어 일을 맡기면 그 자리에 agent 기다림이 열리고, 그 턴이 끝나면 결과로 닫힌다.
--
-- workflow_wait
--   kind     approve · signal · agent. 코드의 짝은 packages/agents 의 workflow-wait.ts 의 WORKFLOW_WAIT_KINDS 다
--   name     agent 면 맡은 에이전트의 이름
--   detail   agent 면 에이전트에게 넘긴 입력
--   answer   agent 면 코드가 받을 결과({ ok, value } 나 { ok: false, error })
--
-- ⚠ 검사만 바꾼다. 줄의 모양 · 권한 · RLS 는 20261126002000 그대로다.

alter table os.workflow_wait drop constraint workflow_wait_kind_check;
alter table os.workflow_wait add constraint workflow_wait_kind_check check (kind in ('approve', 'signal', 'agent'));
