-- 배포된 에이전트의 실행 기록(os.deployment_run)을 지운다(2026-11-19). 배포된 에이전트 상세의 「실행 기록」 탭을 걷었고, 실행은 프로젝트의
-- 세션으로 보인다(docs/decisions/2026-11-19-배포된-에이전트-상세의-실행-기록-탭을-걷는다.md). 코드는 이 표를 더 읽고 쓰지 않는다.
--
-- deployment_run            실행 한 줄. 색인(deployment_run_event · deployment_run_list) · 검사 · 외래 키 · RLS 정책 · 순번은 표와 함께 지워진다
-- app_wake.run_id           앱이 청한 재실행이 잡은 실행의 번호. 외래 키가 아니고 가리킬 표가 없어져 칸도 지운다
--
-- ⚠ 같은 이벤트 번호를 한 번만 실행하던 일(deployment_run_event 부분 유일 색인)은 재실행 줄이 맡는다. 시계는 재실행 줄을 먼저
--   `status = 'pending'` 조건의 update 로 fired · skipped 로 잡고(os.app_wake), 잡은 쪽만 세션을 연다. 프로젝트의 트리거는 원래부터
--   os.project_trigger_run 이 지킨다.
-- ⚠ 두 번에 나누는 규칙(.claude/rules/database.md)과 어긋난다. 코드가 이 표를 더 쓰지 않게 하는 변경과 같은 PR 이다. 다만 같은 PR 의
--   20261118002000 이 표 이름을 이미 바꿔 직전 코드(main)는 마이그레이션과 앱 배포 사이에 배포된 에이전트를 어차피 읽지 못하므로,
--   이 DROP 이 그 틈을 더 넓히지 않는다(사람이 2026-11-19 에 함께 내기로 정했다). 이 파일은 늘 20261118007000 뒤에 온다.

drop table if exists os.deployment_run;

alter table os.app_wake drop column if exists run_id;
