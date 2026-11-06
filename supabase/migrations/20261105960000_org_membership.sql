-- 12c(조직 만들기 · 초대 · 구성원 빼기). 사람이 조직을 세우고 이메일로 초대하며 구성원을 빼거나 역할을 바꾼다
-- (docs/decisions/2026-11-05-조직은-사람이-세우고-초대는-이메일에-묶인-링크로-하며-뺀-사람은-다음-요청부터-막는다.md).
--
-- member      뺀 때(removed_at)를 더한다. 뺀 사람의 행은 지우지 않는다. 그 사람이 남긴 채널 메시지 · 끝낸 스레드가 이 행을 가리키고
--             (on delete cascade), 메시지는 덧붙이기만 하는 표라 함께 지워지면 안 된다. 명부 · 소속 · 「조직의 사람인가」는 뺀 사람을 세지 않는다.
--             다시 초대를 받으면 removed_at 을 비운다
-- invitation  조직의 초대. 이메일 하나에 묶이고 토큰은 SHA-256 해시로만 둔다. 7일 뒤 끝나고(만료는 서버가 판정한다) 한 번만 받는다
--
-- ⚠ 받기와 취소는 같은 행에 함께 적히지 않는다. 받기는 accepted_at 이 빈 행만 고쳐 둘이 함께 받아도 하나만 받는다.
-- ⚠ invited_by 는 초대한 그 조직의 구성원을 가리킨다. accepted_by 는 아직 그 조직의 사람이 아니었으므로 외래 키를 걸지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.member add column removed_at timestamptz;

create table os.invitation
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    email text not null check (email = lower(btrim(email)) and email <> ''),
    role text not null check (role in ('owner', 'member')),
    token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
    invited_by uuid not null,
    created_at timestamptz not null,
    expires_at timestamptz not null,
    accepted_at timestamptz,
    accepted_by uuid,
    revoked_at timestamptz,
    check (expires_at > created_at),
    check ((accepted_at is null) = (accepted_by is null)),
    check (accepted_at is null or revoked_at is null),
    foreign key (tenant_id, invited_by) references os.member (tenant_id, user_id) on delete cascade
);

create index invitation_tenant on os.invitation (tenant_id, created_at);

-- RLS 는 모두 거절한다. 서버(service_role, 로컬에서는 소유자)만 표를 읽고 쓴다
do
$$
declare
    t text;
begin
    foreach t in array array['invitation']
    loop
        execute format('alter table os.%I enable row level security', t);
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;
