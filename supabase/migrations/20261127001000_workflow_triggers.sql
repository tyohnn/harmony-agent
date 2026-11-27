-- 워크플로의 일정 · 웹훅 트리거(2026-11-27).
-- 일정과 웹훅이 연 실행은 트리거 번호를 달아 같은 때 · 같은 웹훅이 두 번 와도 한 번만 열리고, 웹훅의 비밀은 워크플로마다 한 줄이다.
--
-- workflow_run
--   trigger_key   일정 · 웹훅이 연 실행의 번호(schedule/<시각> · webhook/<webhook-id>). 손으로 연 실행은 null 이다
--
-- workflow_hook
--   secret        웹훅 서명(Standard Webhooks)의 비밀. 커널만 읽고, 보여 주는 일은 커널의 도구가 정한다
--
-- ⚠ 같은 워크플로에서 같은 trigger_key 는 한 줄뿐이다(workflow_run_trigger_key). 메모리 구현의 같은 규칙과 짝이다.
-- ⚠ RLS 는 모두 거절이다. 커널은 service_role 로 붙고 조직으로 좁히는 일은 packages/store 의 질의가 한다.

alter table os.workflow_run add column trigger_key text;

create unique index workflow_run_trigger_key on os.workflow_run (workflow_id, trigger_key) where trigger_key is not null;

create table os.workflow_hook
(
    workflow_id uuid primary key,
    tenant_id uuid not null,
    secret text not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    foreign key (workflow_id, tenant_id) references os.workflow (id, tenant_id) on delete cascade
);

revoke all on os.workflow_hook from anon, authenticated;
grant select, insert, update, delete on os.workflow_hook to service_role;
alter table os.workflow_hook enable row level security;
create policy workflow_hook_deny_all on os.workflow_hook as restrictive for all to public using (false) with check (false);
