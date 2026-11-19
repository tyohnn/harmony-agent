-- 조직마다 하나인 순서 있는 이벤트 로그와 소비자의 커서(2026-11-19,
-- docs/decisions/2026-11-19-조직마다-하나의-순서-있는-로그를-두고-신호와-스레드-끝-알림은-커서로-따라간다.md).
--
-- tenant_log_head     조직마다 한 줄. 마지막으로 덧붙인 번호(seq)다
-- tenant_event        (조직, 번호)마다 한 줄. 때 · 종류 · 토픽만 든다. 글 · 제목 · 사람 이름은 싣지 않는다
-- tenant_log_cursor   (소비자, 조직)마다 한 줄. 그 소비자가 넘긴 마지막 번호다
--
-- ⚠ 번호는 bigserial 이 아니라 머리 줄에서 센다. 덧붙이기는 한 문장에서 머리 줄을 올리고(upsert 가 줄을 잠근다) 그 번호로 이벤트를 넣는다.
--   같은 조직의 덧붙이기는 머리 줄의 잠금에서 줄을 서므로 커밋된 차례와 번호의 차례가 같다. bigserial 이면 늦게 커밋된 작은 번호를
--   `seq > 커서` 읽기가 건너뛴다.
-- ⚠ kind 칸의 값은 packages/agents/src/tenant-log.ts 의 TENANT_EVENT_KINDS 와 짝이다. 더하기만 해서 제약은 두지 않는다.
-- ⚠ tenant_event 는 덧붙이기만 한다(os.append_only). 보관 기한(7일)이 지난 줄을 지우는 것은 된다. 머리 줄은 지워도 줄지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 읽고 쓴다.

create table os.tenant_log_head
(
    tenant_id uuid primary key references os.tenant (id) on delete cascade,
    seq bigint not null default 0
);

create table os.tenant_event
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    seq bigint not null,
    at timestamptz not null,
    kind text not null,
    topics text[] not null,
    primary key (tenant_id, seq)
);

-- 보관 기한을 지우는 질의가 때로 찾는다
create index tenant_event_at_idx on os.tenant_event (at);

create table os.tenant_log_cursor
(
    consumer text not null,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    seq bigint not null,
    primary key (consumer, tenant_id)
);

create trigger tenant_event_append_only before update on os.tenant_event for each row execute function os.append_only();

alter table os.tenant_log_head enable row level security;
revoke all on os.tenant_log_head from anon, authenticated;
grant select, insert, update, delete on os.tenant_log_head to service_role;
create policy tenant_log_head_deny_all on os.tenant_log_head as restrictive for all to public using (false) with check (false);

alter table os.tenant_event enable row level security;
revoke all on os.tenant_event from anon, authenticated;
grant select, insert, update, delete on os.tenant_event to service_role;
create policy tenant_event_deny_all on os.tenant_event as restrictive for all to public using (false) with check (false);

alter table os.tenant_log_cursor enable row level security;
revoke all on os.tenant_log_cursor from anon, authenticated;
grant select, insert, update, delete on os.tenant_log_cursor to service_role;
create policy tenant_log_cursor_deny_all on os.tenant_log_cursor as restrictive for all to public using (false) with check (false);
