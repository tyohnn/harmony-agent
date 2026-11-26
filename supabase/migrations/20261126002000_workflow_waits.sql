-- 워크플로 실행이 기다리는 자리(2026-11-26): 승인(ctx.approve)과 신호(ctx.waitFor).
-- 실행의 자리(idx)마다 한 줄이고, 노드가 기다리기 시작할 때 열려 답이 오거나 기한이 지나면 닫힌다.
--
-- workflow_wait
--   kind              approve · signal. 코드의 짝은 packages/agents 의 workflow-wait.ts 의 WORKFLOW_WAIT_KINDS 다
--   name              승인이면 사람에게 보이는 제목, 신호면 신호 이름
--   detail            승인의 자세한 글. 코드가 넘긴 값 그대로이고, 없으면 비운다
--   deadline          이때까지 답이 없으면 닫는다
--   closed_at         닫힌 때. 열려 있으면 비운다. 한 번만 적힌다(닫는 update 가 closed_at is null 을 본다)
--   answer            받은 답. 기한이 지나 닫혔으면 비운다
--   answered_by       답한 사람. 기한이 지났거나 사람이 아닌 쪽(신호)이 답했으면 비운다
-- notification.source 받은편지함의 보낸 이에 workflow_approval(워크플로가 승인을 기다린다)을 더한다. 코드의 짝은 inbox.ts 의 NoticeSource 다
--
-- ⚠ 줄은 그 조직의 실행을 가리킨다. 외래 키가 (run_id, tenant_id) 쌍을 가리켜 다른 조직의 실행을 가리키지 못한다.
-- ⚠ 여는 insert 와 닫는 update 는 같은 문장에서 실행이 도는지 본다. 끝난 실행의 기다림은 열리지도 닫히지도 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.workflow_wait
(
    run_id uuid not null,
    tenant_id uuid not null,
    idx integer not null check (idx >= 0),
    kind text not null check (kind in ('approve', 'signal')),
    name text not null check (char_length(name) between 1 and 200),
    detail jsonb,
    opened_at timestamptz not null,
    deadline timestamptz not null,
    closed_at timestamptz,
    answered_by text,
    answer jsonb,
    primary key (run_id, idx),
    foreign key (run_id, tenant_id) references os.workflow_run (id, tenant_id) on delete cascade,
    check (closed_at is not null or (answer is null and answered_by is null))
);

revoke all on os.workflow_wait from anon, authenticated;
grant select, insert, update, delete on os.workflow_wait to service_role;
alter table os.workflow_wait enable row level security;
create policy workflow_wait_deny_all on os.workflow_wait as restrictive for all to public using (false) with check (false);

alter table os.notification drop constraint notification_source_check;
alter table os.notification add constraint notification_source_check check (source ->> 'type' in ('app_actor', 'session_actor', 'memory_compiler', 'channel_mention', 'workflow_approval'));
