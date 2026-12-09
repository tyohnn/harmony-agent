-- 채널 스레드의 뿌리 메시지 층을 지운다(2026-12-09, PR-C).
--
-- 세션이 작업과 끝남을 들고(20261209000000), 옛 줄은 옮겼으며(20261209001000), 커널은 뿌리 없이 세션을 연다(PR-B2).
-- 그래서 세션 · 작업이 뿌리 메시지를 가리키던 칸(session.thread_id · task.thread_id)과 뿌리마다의 끝남(os.thread_closure)을 지운다.
--
-- ⚠ 칸을 지우는 변경은 보통 두 번에 나누지만(.claude/rules/database.md) 쓰는 사람이 없어 바로 지운다(2026-12-09 사람의 결정).
-- ⚠ 뿌리를 가리켰는데 프로젝트를 채우지 못한 세션(걷은 팀 채널의 스레드 · 사라진 뿌리)은 지운다. 칸을 지운 뒤 남기면 채널도 프로젝트도 없는
--   세션이 되어 조직의 누구나 본다(보안 리뷰 2026-11-20 과 같은 이유). 세션을 가리키는 표는 cascade · set null 로 따라간다.
--   파일 DB 는 같은 규칙을 packages/agents 의 session-legacy.ts(withSessionWork)가 맡는다.

delete from os.session where thread_id is not null and project_id is null;

drop index if exists os.session_thread_agent_instance;

alter table os.session drop column thread_id;

alter table os.task drop column thread_id;

drop table os.thread_closure;
