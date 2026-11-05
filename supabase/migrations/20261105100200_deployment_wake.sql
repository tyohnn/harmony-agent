-- 8단계(깨우기). 배포(instance)에 Managed Agents 예약 배포의 상태를 더하고, 깨울 때마다 실행 한 줄과 웹훅 비밀을 둔다.
--
-- instance.status            active · paused · archived. 보관은 끝이라 장부가 더 바꾸지 않는다
-- instance.paused_reason     멈춘 까닭 {type: "manual"} · {type: "error", error: {type, message}}
-- instance.status_changed_at 상태를 바꾼 때. 되살린 뒤에는 그다음 예약 시각부터 돈다
-- instance.hook_target       웹훅이 오면 새 세션을 열지(new_session), 마지막 세션에 이어 말할지(latest_session)
-- deployment_run             깨운 실행 한 줄(Managed Agents 의 deployment_run). 무엇이 깨웠는지와 연 세션이나 오류
-- deployment_secret          배포마다 하나인 들어오는 웹훅의 서명 비밀(Standard Webhooks 의 whsec_)
--
-- ⚠ 같은 배포의 같은 예약 시각과 같은 웹훅 사건 번호는 한 번만 실행으로 잡힌다(부분 유일 색인). 깨우는 쪽이 둘이어도 세션은 하나다.
-- ⚠ 세션을 지우면 실행 기록은 남고 세션 번호만 비운다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.instance
    add column status text not null default 'active' check (status in ('active', 'paused', 'archived')),
    add column paused_reason jsonb,
    add column status_changed_at timestamptz,
    add column hook_target text not null default 'new_session' check (hook_target in ('new_session', 'latest_session'));

create table os.deployment_run
(
    id uuid primary key,
    seq bigserial not null,
    tenant_id uuid not null,
    deployment_id uuid not null,
    trigger text not null check (trigger in ('schedule', 'webhook', 'manual')),
    scheduled_at timestamptz,
    event_id text,
    status text not null default 'started' check (status in ('started', 'succeeded', 'failed')),
    session_id uuid,
    error jsonb,
    started_at timestamptz not null,
    settled_at timestamptz,
    foreign key (deployment_id, tenant_id) references os.instance (id, tenant_id) on delete cascade,
    foreign key (session_id, tenant_id) references os.session (id, tenant_id) on delete set null (session_id),
    check ((trigger = 'schedule') = (scheduled_at is not null)),
    check (event_id is null or trigger = 'webhook'),
    check (status <> 'succeeded' or error is null),
    check (status <> 'failed' or error is not null)
);

create unique index deployment_run_scheduled on os.deployment_run (deployment_id, scheduled_at) where scheduled_at is not null;
create unique index deployment_run_event on os.deployment_run (deployment_id, event_id) where event_id is not null;
create index deployment_run_list on os.deployment_run (tenant_id, deployment_id, started_at desc, seq desc);

create table os.deployment_secret
(
    deployment_id uuid primary key,
    tenant_id uuid not null,
    secret text not null,
    created_at timestamptz not null,
    foreign key (deployment_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

do
$$
declare
    t text;
begin
    foreach t in array array['deployment_run', 'deployment_secret']
    loop
        execute format('revoke all on os.%I from anon, authenticated', t);
        execute format('grant select, insert, update, delete on os.%I to service_role', t);
        execute format('alter table os.%I enable row level security', t);
        execute format('create policy %I on os.%I as restrictive for all to public using (false) with check (false)', t || '_deny_all', t);
    end loop;
end;
$$;

grant usage on sequence os.deployment_run_seq_seq to service_role;
