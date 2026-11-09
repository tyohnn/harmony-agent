-- 조직에 하나로 적힌 옛 읽음을 사람마다의 읽음으로 옮긴다(2026-11-09). 20261109005000_notification_reader.sql 의 다음 걸음이다.
--
-- 옛 읽음(notification.read_at)은 「조직의 누군가가 읽었다」였고, 사람마다의 읽음이 생긴 뒤에는 모두의 읽음으로 읽어 왔다. 그 뜻을 그대로 옮겨,
-- 읽음이 적힌 알림마다 지금 그 조직의 구성원 모두에게 같은 때의 읽음 한 줄을 둔다. 받는 사람이 정해진 알림은 그 사람에게만 둔다.
--
-- ⚠ 이 마이그레이션이 적용된 뒤의 코드는 read_at 을 읽지도 쓰지도 않는다. 칸을 지우는 일은 이 코드가 배포된 다음 마이그레이션에서 한다
--    (.claude/rules/database.md 「두 번에 나눈다」). 그 사이 직전 코드가 read_at 에 적는 읽음은 옮기지 않는다(그 알림은 다시 읽지 않은 것이 된다).
-- ⚠ 이미 사람마다의 읽음이 있으면 그 줄을 둔다(처음 읽은 때가 남는다).

insert into os.notification_read (tenant_id, notification_id, user_id, read_at)
select n.tenant_id, n.id, m.user_id, n.read_at
from os.notification n
join os.member m on m.tenant_id = n.tenant_id
where n.read_at is not null
  and (n.recipient_user_id is null or n.recipient_user_id = m.user_id)
on conflict (notification_id, user_id) do nothing;
