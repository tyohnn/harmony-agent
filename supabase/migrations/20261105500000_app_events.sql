-- 8b(앱 이벤트). 설치한 앱의 MCP Events 구독이 배포를 깨운다.
--
-- app_subscription           앱 하나가 배포 하나를 깨우는 구독. 받을 사건의 이름 여럿과, 우리가 만들어 앱에 넘긴 whsec_ 비밀을 둔다
-- deployment_run.source      앱 이벤트가 깨운 실행이면 그 앱과 사건 {type: "app_event", appId, appName, event, subscriptionId}
--
-- ⚠ 구독은 (tenant_id, app_id, deployment_id) 하나에 하나다. 다시 세우면 번호를 두고 칸만 바꾼다. 콜백 주소가 구독 번호로 서기 때문이다.
-- ⚠ 앱 이벤트가 깨운 실행은 trigger 가 webhook 이고 event_id 는 '<앱 번호>/<webhook-id>' 다. 같은 사건은 deployment_run_event 색인이 한 번만 받는다.
-- ⚠ 설치한 앱은 아직 표가 아니라 파일에 있어서 app_id 는 외래 키가 아니다(2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

alter table os.deployment_run
    add column source jsonb check (source is null or (trigger = 'webhook' and source ->> 'type' = 'app_event'));

create table os.app_subscription
(
    id uuid primary key,
    seq bigserial not null,
    tenant_id uuid not null,
    app_id text not null,
    deployment_id uuid not null,
    event_names text[] not null check (cardinality(event_names) > 0),
    secret text not null,
    status text not null check (status in ('pending', 'active')),
    created_at timestamptz not null,
    updated_at timestamptz not null,
    unique (tenant_id, app_id, deployment_id),
    foreign key (deployment_id, tenant_id) references os.instance (id, tenant_id) on delete cascade
);

create index app_subscription_list on os.app_subscription (tenant_id, created_at, seq);

alter table os.app_subscription enable row level security;
revoke all on os.app_subscription from anon, authenticated;
grant select, insert, update, delete on os.app_subscription to service_role;
grant usage on sequence os.app_subscription_seq_seq to service_role;
create policy app_subscription_deny_all on os.app_subscription as restrictive for all to public using (false) with check (false);
