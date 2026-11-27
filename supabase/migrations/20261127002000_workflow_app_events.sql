-- 워크플로의 앱 이벤트 구독(2026-11-27).
-- 코드의 appEvent() 마다 앱에 신청한 MCP Events 구독 한 줄과 그 서명 비밀이다. 콜백은 /api/workflows/<워크플로>/app-events/<구독> 이다.
--
-- workflow_app_event
--   app_id · event   구독한 앱과 이벤트 이름
--   secret           앱이 콜백에 서명하는 비밀(Standard Webhooks). 커널만 읽는다
--   status           pending(앱에 신청하는 중) · active(앱이 받아 줌)
--
-- ⚠ (워크플로, 앱, 이벤트)마다 한 줄이다(workflow_app_event_target). 메모리 구현의 같은 규칙과 짝이다.
-- ⚠ RLS 는 모두 거절이다. 커널은 service_role 로 붙고 조직으로 좁히는 일은 packages/store 의 질의가 한다.

create table os.workflow_app_event
(
    id uuid primary key,
    tenant_id uuid not null,
    workflow_id uuid not null,
    app_id text not null,
    event text not null,
    secret text not null,
    status text not null check (status in ('pending', 'active')),
    created_at timestamptz not null,
    updated_at timestamptz not null,
    foreign key (workflow_id, tenant_id) references os.workflow (id, tenant_id) on delete cascade
);

create unique index workflow_app_event_target on os.workflow_app_event (workflow_id, app_id, event);

revoke all on os.workflow_app_event from anon, authenticated;
grant select, insert, update, delete on os.workflow_app_event to service_role;
alter table os.workflow_app_event enable row level security;
create policy workflow_app_event_deny_all on os.workflow_app_event as restrictive for all to public using (false) with check (false);
