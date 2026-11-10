-- 앱 화면의 공유(2026-11-10, 3a, docs/decisions/2026-11-10-앱-화면의-공유는-공유한-때의-복사본이고-보기만-한다.md).
-- 사람이 세션 안의 앱 화면 하나를 조직에 공유하면 그때의 화면(도구 입력 · 결과 · 화면 상태 · 틀의 HTML)을 복사해 둔다.
--
-- widget_share   공유 하나. (세션, 화면, 만든 사람)마다 한 줄이고 snapshot 에 복사본을 든다
--
-- ⚠ session_id 에는 외래 키를 걸지 않는다. 세션을 지워도 공유는 남는다(복사본이다). 조직을 지우면 함께 지워진다.
-- ⚠ 누가 공유하고 보고 거두는지는 서버(커널의 widget-shares.ts)가 판정한다. 표는 그 조직의 세션에서 만든 공유인지만 지킨다.
-- ⚠ 복사본의 상한(1MB)은 packages/apps 의 SNAPSHOT_MAX 와 짝이다(widget_share_snapshot_size, 여유를 두어 2MB).
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓴다.

create table os.widget_share
(
    id uuid primary key,
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    session_id uuid not null,
    tool_use_id text not null check (tool_use_id <> ''),
    app_id text not null check (app_id <> ''),
    created_by uuid not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    snapshot jsonb not null,
    constraint widget_share_one unique (tenant_id, session_id, tool_use_id, created_by),
    constraint widget_share_snapshot_size check (octet_length(snapshot::text) <= 2000000)
);

alter table os.widget_share enable row level security;
revoke all on os.widget_share from anon, authenticated;
grant select, insert, update, delete on os.widget_share to service_role;
create policy widget_share_deny_all on os.widget_share as restrictive for all to public using (false) with check (false);
