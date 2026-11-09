-- 사람의 브라우저(확장, 2026-11-09, docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md).
--
-- browser_link      사람이 「브라우저 잇기」로 만든 잇기 열쇠. 사람 하나의 것이라 조직이 없다. 열쇠의 원문은 적지 않고 SHA-256 해시만 적는다.
-- browser_command   시스템 도구가 그 사람의 확장에 낸 명령. 명령을 낸 세션의 조직 아래에 선다. 확장은 열쇠로만 꺼낸다.
-- browser_host      그 사람이 「항상 허용」한 호스트. 사람 × 호스트로 한 줄이다.
--
-- ⚠ user_id 는 외래 키를 걸지 않는다(updated_by 와 같은 까닭). 로컬 계정과 Supabase Auth 의 사람이 같은 칸을 쓴다.
-- ⚠ status 는 코드의 BrowserCommandStatus(packages/agents/src/store-browser.ts)와 짝이다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.browser_link
(
    id uuid primary key,
    user_id uuid not null,
    label text not null,
    token_hash text not null constraint browser_link_token_hash_key unique,
    created_at timestamptz not null,
    last_seen_at timestamptz,
    revoked_at timestamptz
);

create index browser_link_user_idx on os.browser_link (user_id, created_at);

create table os.browser_command
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    session_id uuid not null,
    user_id uuid not null,
    link_id uuid not null references os.browser_link (id) on delete cascade,
    kind text not null check (kind <> ''),
    input jsonb not null,
    status text not null constraint browser_command_status_check check (status in ('pending', 'taken', 'done', 'expired')),
    result jsonb,
    created_at timestamptz not null,
    taken_at timestamptz,
    finished_at timestamptz,
    expires_at timestamptz not null,
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete cascade
);

create index browser_command_pending_idx on os.browser_command (link_id, created_at) where status = 'pending';

create table os.browser_host
(
    user_id uuid not null,
    host text not null check (host <> '' and host = lower(host)),
    created_at timestamptz not null,
    primary key (user_id, host)
);

alter table os.browser_link enable row level security;
alter table os.browser_command enable row level security;
alter table os.browser_host enable row level security;
revoke all on os.browser_link from anon, authenticated;
revoke all on os.browser_command from anon, authenticated;
revoke all on os.browser_host from anon, authenticated;
grant select, insert, update, delete on os.browser_link to service_role;
grant select, insert, update, delete on os.browser_command to service_role;
grant select, insert, update, delete on os.browser_host to service_role;
create policy browser_link_deny_all on os.browser_link as restrictive for all to public using (false) with check (false);
create policy browser_command_deny_all on os.browser_command as restrictive for all to public using (false) with check (false);
create policy browser_host_deny_all on os.browser_host as restrictive for all to public using (false) with check (false);
