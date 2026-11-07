-- os 창구의 차례 장부(2026-11-06, docs/decisions/2026-11-06-에이전트의-차례는-Workflow-SDK-의-단계로-나눠-돌리고-durable-harness-는-쓰지-않는다.md).
-- 실물 차례 하나가 시스템 도구의 창구를 열면 그 차례를 여기에 적는다. 창구는 어느 인스턴스가 요청을 받아도 이 표로 판정한다.
--
-- system_turn            도는 차례 하나. 세션 · 그 세션을 연 배포 · 준 도구의 이름 · 차례를 시작한 이 · 만료
-- system_turn_call       클로드 코드가 PreToolUse 훅으로 알린 시스템 도구의 호출. 창구는 여기 적힌 호출만 한 번 처리한다. 사람에게 묻는 동안은 held
-- system_turn_approval   DM 을 연 사람이 더 넓은 자리에 쓰기를 허락한 호출. 하나가 호출 하나에만 쓰인다
--
-- ⚠ 차례는 커널의 세션 아래에 선다. 세션을 지우면 함께 지워지고(on delete cascade), 다른 조직의 세션에는 외래 키가 막는다.
-- ⚠ 견줄 열쇠(key)는 커널이 도구의 입력을 sha256 으로 줄여 적는다. 입력(쓰려는 글)은 이 표에 남지 않는다.
-- ⚠ 차례가 끝나면 커널이 지운다. 함수가 죽어 지우지 못한 차례는 만료(expires_at)가 지나면 없는 것으로 읽고, 다음에 그 세션의 차례를 열 때 지운다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.system_turn
(
    id uuid primary key,
    tenant_id uuid not null,
    session_id uuid not null,
    instance_id text not null check (length(instance_id) between 1 and 200),
    tools text[] not null,
    principal jsonb not null check (jsonb_typeof(principal) = 'object'),
    expires_at timestamptz not null,
    created_at timestamptz not null default now(),
    unique (id, tenant_id),
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade
);

create index system_turn_session on os.system_turn (session_id, expires_at);

create table os.system_turn_call
(
    turn_id uuid not null,
    tenant_id uuid not null,
    tool_use_id text not null check (length(tool_use_id) between 1 and 200),
    key text check (length(key) between 1 and 200),
    held boolean not null default false,
    primary key (turn_id, tool_use_id),
    foreign key (turn_id, tenant_id) references os.system_turn (id, tenant_id) on delete cascade
);

create table os.system_turn_approval
(
    id bigserial primary key,
    turn_id uuid not null,
    tenant_id uuid not null,
    key text not null check (length(key) between 1 and 200),
    foreign key (turn_id, tenant_id) references os.system_turn (id, tenant_id) on delete cascade
);

create index system_turn_approval_key on os.system_turn_approval (turn_id, key, id);

alter table os.system_turn enable row level security;
alter table os.system_turn_call enable row level security;
alter table os.system_turn_approval enable row level security;
revoke all on os.system_turn, os.system_turn_call, os.system_turn_approval from anon, authenticated;
grant select, insert, update, delete on os.system_turn, os.system_turn_call, os.system_turn_approval to service_role;
grant usage on sequence os.system_turn_approval_id_seq to service_role;
create policy system_turn_deny_all on os.system_turn as restrictive for all to public using (false) with check (false);
create policy system_turn_call_deny_all on os.system_turn_call as restrictive for all to public using (false) with check (false);
create policy system_turn_approval_deny_all on os.system_turn_approval as restrictive for all to public using (false) with check (false);
