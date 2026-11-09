-- 받은편지함의 받는 사람과 사람마다의 읽음(2026-11-09). 채널에서 사람을 부른 말이 그 사람에게만 알림으로 가고, 읽음은 사람마다 따로 적는다.
--
-- notification.recipient_user_id  받는 사람. 비면 그 알림이 나온 대화를 볼 수 있는 사람 모두다(지금까지의 알림)
-- notification_read               사람마다의 읽음. 알림 하나 · 사람 하나에 한 줄이고, 처음 읽은 때만 남는다
--
-- ⚠ notification.read_at(조직에 하나인 옛 읽음)은 더 쓰지 않고 읽기만 한다. 사람마다의 읽음이 없으면 옛 읽음을 모두의 읽음으로 읽는다.
--    칸을 지우는 일은 다음 마이그레이션에서 한다(.claude/rules/database.md 「두 번에 나눈다」).
-- ⚠ 보낸 이의 종류에 channel_mention 을 더한다. packages/agents 의 inbox.ts 의 NoticeSource 와 짝이다(notification_source_check).
-- ⚠ 사람 번호는 외래 키가 아니다. 조직에서 뺀 사람의 알림과 읽음도 남기고, 누가 무엇을 보는지는 커널(inbox.ts)이 판정한다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.notification add column recipient_user_id uuid;

alter table os.notification drop constraint notification_source_check;
alter table os.notification add constraint notification_source_check check (source ->> 'type' in ('app_actor', 'session_actor', 'memory_compiler', 'channel_mention'));

create index notification_recipient on os.notification (tenant_id, recipient_user_id) where recipient_user_id is not null;

create table os.notification_read
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    notification_id uuid not null references os.notification (id) on delete cascade,
    user_id uuid not null,
    read_at timestamptz not null,
    primary key (notification_id, user_id)
);

create index notification_read_reader on os.notification_read (tenant_id, user_id);

alter table os.notification_read enable row level security;
revoke all on os.notification_read from anon, authenticated;
grant select, insert, update, delete on os.notification_read to service_role;
create policy notification_read_deny_all on os.notification_read as restrictive for all to public using (false) with check (false);
