-- 7b-2(원격 앱 서버의 OAuth 2.1). 앱의 자격 증명 금고.
--
-- app_credential      테넌트 하나 · 앱 하나에 한 줄. 연결 상태와 토큰을 쓸 자원 · 범위, 그리고 커널이 봉인한 토큰 묶음과 진행 중인 인가 흐름을 둔다
--
-- ⚠ sealed · pending 은 커널이 KERNEL_VAULT_KEY 로 봉인한 글(AES-256-GCM)이다. 이 표에는 토큰이 평문으로 들어오지 않고, DB 를 읽어도 열쇠
--   없이는 풀리지 않는다. 봉인은 (테넌트, 앱, 쓰임)에 묶여 있어 다른 줄로 옮겨 적으면 풀리지 않는다.
-- ⚠ 봉인하지 않은 칸(status · issuer · client_id · resource · scope · expires_at)은 비밀이 아니다. 화면의 연결 상태와 토큰을 보낼 서버를 고르는 데 쓴다.
-- ⚠ 설치한 앱은 아직 표가 아니라 파일에 있어서 app_id 는 외래 키가 아니다(app_subscription 과 같다). 앱을 지울 때 커널이 이 줄을 지운다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.app_credential
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    status text not null check (status in ('pending', 'connected', 'needs-reconnect')),
    reason text check (reason is null or reason in ('expired', 'revoked', 'scope', 'server-changed', 'unreadable')),
    issuer text,
    client_id text,
    resource text,
    scope text,
    required_scope text,
    expires_at timestamptz,
    sealed text,
    pending text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    primary key (tenant_id, app_id),
    check (status <> 'connected' or sealed is not null)
);

alter table os.app_credential enable row level security;
revoke all on os.app_credential from anon, authenticated;
grant select, insert, update, delete on os.app_credential to service_role;
create policy app_credential_deny_all on os.app_credential as restrictive for all to public using (false) with check (false);
