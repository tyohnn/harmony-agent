-- 밖에서 서명해 넣은 신호의 배달 번호(2026-11-27).
-- 신호 창구는 기다림을 닫을 때 answered_by 에 'webhook:<webhook-id>' 를 적는다. 같은 배달이 동시에 두 번 와도 한 실행에서 한 자리만 닫게 DB 가 막는다.
--
-- ⚠ 사람의 답(answered_by 가 사람 번호)은 여러 자리를 닫으므로 webhook: 로 시작하는 줄만 묶는다. 메모리 구현의 같은 규칙과 짝이다.

create unique index workflow_wait_delivery on os.workflow_wait (tenant_id, run_id, answered_by) where answered_by like 'webhook:%';
