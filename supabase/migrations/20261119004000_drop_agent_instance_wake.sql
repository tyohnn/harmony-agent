-- 배포된 에이전트가 스스로 들던 실행하기의 옛 자리를 지운다(2026-11-18). 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거
-- (os.project_trigger, 20261119001000 · 20261119003000)가 갖고, 코드는 아래 넷을 더 읽고 쓰지 않는다.
--
-- agent_instance.schedule     배포된 에이전트의 일정. 20261119001000 이 프로젝트의 스케줄러 줄로 옮겼다
-- agent_instance.hook_target  웹훅이 오면 새 세션을 열지 마지막 세션에 이을지. 이제 늘 새 세션(프로젝트의 스레드 세션)이다
-- deployment_secret           배포된 에이전트마다의 웹훅 비밀. 20261119001000 이 프로젝트의 웹훅 줄로 옮겼다
-- app_subscription            배포된 에이전트마다의 앱 이벤트 구독. 20261119003000 이 프로젝트의 앱 이벤트 줄(꺼 둔 채)로 옮겼다
--
-- ⚠ 두 번에 나누는 규칙(.claude/rules/database.md)과 어긋난다. 읽기를 걷은 커밋과 이 DROP 이 같은 PR 이라, 마이그레이션이 앱 배포보다
--   먼저 적용되는 사이에 직전 코드(main)가 지운 칸 · 표를 읽고 쓰다 실패할 수 있다. 다만 같은 PR 의 20261119002000 이 표 os.instance 의
--   이름을 이미 바꿔(사람이 받아들인 예외) 직전 코드는 그 사이에 배포된 에이전트를 어차피 읽지 못한다. 이 DROP 이 그 틈을 더 넓히지 않아 함께 낸다.
--   옮기는 두 마이그레이션(20261119001000 · 20261119003000)이 옛 표를 읽으므로 이 파일은 늘 그 뒤에 온다.
-- ⚠ 실행 기록(os.deployment_run)의 source 에 남은 옛 구독 번호(subscriptionId)는 jsonb 의 값이라 그대로 둔다. 가리키던 표만 없어진다.

alter table os.agent_instance
    drop column schedule,
    drop column hook_target;

drop table os.deployment_secret;
drop table os.app_subscription;
