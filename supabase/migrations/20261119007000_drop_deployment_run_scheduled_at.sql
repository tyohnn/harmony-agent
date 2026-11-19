-- 배포된 에이전트의 실행 기록에서 예약 시각 칸을 지운다(2026-11-19). 배포된 에이전트가 스스로 들던 스케줄러는 프로젝트의 트리거로
-- 옮겼고(20261119001000), 20261119006000 이 실행의 종류를 수동 · 앱만 남기며 이 칸을 늘 비워 두게 했다. 코드는 이 칸을 더 읽고 쓰지 않는다.
--
-- deployment_run.scheduled_at         같은 일정의 같은 시각을 한 번만 실행하던 예약 시각
-- deployment_run_scheduled            그 시각을 배포된 에이전트마다 유일하게 지키던 부분 유일 색인(20261105100200)
-- deployment_run_scheduled_check      칸을 늘 비워 두게 한 검사(20261119006000)
--
-- ⚠ 두 번에 나누는 규칙(.claude/rules/database.md)과 어긋난다. 칸을 더 쓰지 않게 한 20261119006000 과 같은 PR 이다. 다만 같은 PR 의
--   20261119002000 이 표 이름을 이미 바꿔 직전 코드(main)는 마이그레이션과 앱 배포 사이에 배포된 에이전트를 어차피 읽지 못하므로,
--   이 DROP 이 그 틈을 더 넓히지 않는다(사람이 2026-11-19 에 함께 내기로 정했다). 이 파일은 늘 20261119006000 뒤에 온다.

alter table os.deployment_run drop constraint if exists deployment_run_scheduled_check;

drop index if exists os.deployment_run_scheduled;

alter table os.deployment_run drop column scheduled_at;
