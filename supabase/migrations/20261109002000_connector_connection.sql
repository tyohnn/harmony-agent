-- B2(콘솔에서 커넥터의 MCP 서버에 OAuth 로 「다시 연결」). 개발자가 제 커넥터의 지켜지는 서버에 맺은 연결이다.
--
-- connector_connection  커넥터 하나 · 개발자 프로필 하나에 한 줄. 콘솔의 「다시 스캔」 · 제출 전 검사 · 하루 한 번의 다시 스캔이 이 토큰으로 도구를 읽는다
--
-- ⚠ 조직의 앱 금고(app_credential)와 따로 둔다. 커넥터와 프로필은 조직의 경계를 지나는 전역의 것이고, 다시 스캔은 사람 없이 돈다.
-- ⚠ sealed · pending 은 커널이 KERNEL_VAULT_KEY 로 봉인한 글이다. 표는 그 글을 풀지 않는다.
-- ⚠ 커넥터나 프로필을 지우면 연결도 함께 지운다.
-- ⚠ RLS 는 모두 거절이다(20261106000000 과 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.connector_connection
(
    connector_id text not null references os.connector (id) on delete cascade,
    publisher_id uuid not null references os.publisher (id) on delete cascade,
    status text not null check (status in ('pending', 'connected', 'needs-reconnect')),
    reason text check (reason in ('expired', 'revoked', 'server-changed', 'unreadable')),
    issuer text,
    client_id text,
    resource text,
    scope text,
    expires_at timestamptz,
    sealed text,
    pending text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (connector_id, publisher_id)
);

alter table os.connector_connection enable row level security;
revoke all on os.connector_connection from anon, authenticated;
grant select, insert, update, delete on os.connector_connection to service_role;
create policy connector_connection_deny_all on os.connector_connection as restrictive for all to public using (false) with check (false);
