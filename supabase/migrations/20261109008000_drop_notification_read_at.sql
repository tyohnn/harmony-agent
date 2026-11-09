-- 조직에 하나로 적힌 옛 읽음 칸을 지운다(2026-11-09). 사람마다의 읽음(20261109005000)과 옮기기(20261109006000)의 마지막 걸음이다.
--
-- ⚠ 20261109006000 을 실은 코드가 배포된 뒤에 낸다. 그 코드부터 장부는 notification.read_at 을 읽지도 쓰지도 않는다
--    (.claude/rules/database.md 「두 번에 나눈다」). 읽음은 os.notification_read 에만 있다.

alter table os.notification drop column read_at;
