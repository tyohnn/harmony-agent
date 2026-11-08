-- 대리 창구의 차례 장부(2026-11-07, docs/decisions/2026-11-06-에이전트의-차례는-Workflow-SDK-의-단계로-나눠-돌리고-durable-harness-는-쓰지-않는다.md).
-- 실물 차례 하나가 대리 창구(실행 구조 C-5)를 열면 그 차례를 여기에 적는다. 창구는 어느 인스턴스가 요청을 받아도 이 표로 위 서버와 그 비밀을 찾는다.
--
-- proxy_turn   도는 차례 하나. 세션 · 봉인한 위 서버(모델 · 앱 서버의 주소와 머리) · 만료
--
-- ⚠ 비밀은 커널이 금고의 열쇠(KERNEL_VAULT_KEY)로 봉인한 글(sealed)로만 적는다. 이 표를 읽어도 금고의 열쇠 없이는 열쇠를 꺼내지 못한다.
-- ⚠ 차례는 커널의 세션 아래에 선다. 세션을 지우면 함께 지워지고(on delete cascade), 다른 조직의 세션에는 외래 키가 막는다.
-- ⚠ 차례가 끝나면 커널이 지운다. 함수가 죽어 지우지 못한 차례는 만료(expires_at)가 지나면 없는 것으로 읽고, 그 조직의 다음 차례를 열 때 모두 지운다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.proxy_turn
(
    id uuid primary key,
    tenant_id uuid not null,
    session_id uuid not null,
    sealed text not null check (length(sealed) between 1 and 65536),
    expires_at timestamptz not null,
    created_at timestamptz not null default now(),
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade
);

create index proxy_turn_session on os.proxy_turn (session_id, expires_at);

alter table os.proxy_turn enable row level security;
revoke all on os.proxy_turn from anon, authenticated;
grant select, insert, update, delete on os.proxy_turn to service_role;
create policy proxy_turn_deny_all on os.proxy_turn as restrictive for all to public using (false) with check (false);
