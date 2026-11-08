-- 자격 증명 금고(2026-11-08, docs/decisions/2026-11-08-자격-증명-금고.md). 조직의 금고가 자격 증명을 담는다: MCP OAuth · Bearer 토큰 · 환경 변수.
--
-- vault              금고. 이름 · 만든 사람 · 보관한 때
-- vault_credential   금고 안의 자격 증명. 종류마다 쓰는 칸이 다르다(mcp_oauth: server_url · connection, bearer: server_url · sealed,
--                    env_var: env_name · sealed · networking · injection · acknowledged)
--
-- ⚠ sealed 는 앱 OAuth 토큰과 같은 봉인(AES-256-GCM, KERNEL_VAULT_KEY)이다. 값은 쓰기만 하고 어떤 읽기 길도 돌려주지 않는다. 장부는 풀지 않는다.
-- ⚠ 금고를 지우면 그 자격 증명도 함께 지운다(on delete cascade). 보관은 읽기만 하게 막는 표지일 뿐 행을 지우지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.vault
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    name text not null check (char_length(name) between 1 and 255),
    created_by text,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    archived_at timestamptz,
    unique (id, tenant_id)
);

create index vault_list on os.vault (tenant_id, created_at, id);

create table os.vault_credential
(
    id uuid primary key,
    tenant_id uuid not null,
    vault_id uuid not null,
    name text not null check (char_length(name) between 1 and 255),
    type text not null check (type in ('mcp_oauth', 'bearer', 'env_var')),
    server_url text check (server_url is null or char_length(server_url) <= 2048),
    env_name text check (env_name is null or char_length(env_name) <= 128),
    sealed text,
    connection text check (connection is null or connection in ('not_connected', 'connected')),
    networking jsonb,
    injection jsonb,
    acknowledged boolean,
    last_used_at timestamptz,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    archived_at timestamptz,
    foreign key (vault_id, tenant_id) references os.vault (id, tenant_id) on delete cascade
);

create index vault_credential_list on os.vault_credential (tenant_id, vault_id, created_at, id);

alter table os.vault enable row level security;
revoke all on os.vault from anon, authenticated;
grant select, insert, update, delete on os.vault to service_role;
create policy vault_deny_all on os.vault as restrictive for all to public using (false) with check (false);

alter table os.vault_credential enable row level security;
revoke all on os.vault_credential from anon, authenticated;
grant select, insert, update, delete on os.vault_credential to service_role;
create policy vault_credential_deny_all on os.vault_credential as restrictive for all to public using (false) with check (false);
