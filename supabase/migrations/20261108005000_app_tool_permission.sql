-- 커넥터의 도구 권한(2026-11-08). 조직이 설치한 앱(커넥터)의 도구마다 늘 허용 · 승인 필요 · 막기를 정한다. 에이전트 정의의 도구 칸이 넘지 못하는 위 한계다.
--
-- app_tool_permission    조직 하나 · 앱 하나 · 도구 하나에 한 줄. 줄이 없으면 정하지 않은 도구라 지금 동작 그대로다(읽기는 묻지 않고 쓰기는 대화의 권한 방식을 따른다).
--
-- ⚠ policy 는 코드의 TOOL_POLICIES(packages/apps/src/tool-permission.ts)와 짝이다. 한쪽을 고치면 다른 쪽도 함께 고친다.
-- ⚠ app_id 는 os.app_installation 의 외래 키가 아니다(app_grant 와 같은 까닭). 앱을 지워도 줄은 남긴다(구성원이 지우고 다시 설치해 소유자의 한계를 벗지 못하게). 줄은 소유자의 정하지 않음으로만 지운다.
-- ⚠ updated_by 는 마지막으로 고친 사람이다. 사람을 뺀 뒤에도 기록은 남아야 해서 외래 키를 걸지 않는다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓰며, 조직 소유자만 고치는 판정은 커널이 한다.

create table os.app_tool_permission
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    app_id text not null,
    tool text not null check (tool <> ''),
    policy text not null constraint app_tool_permission_policy_check check (policy in ('allow', 'ask', 'block')),
    updated_by uuid,
    updated_at timestamptz not null,
    primary key (tenant_id, app_id, tool)
);

alter table os.app_tool_permission enable row level security;
revoke all on os.app_tool_permission from anon, authenticated;
grant select, insert, update, delete on os.app_tool_permission to service_role;
create policy app_tool_permission_deny_all on os.app_tool_permission as restrictive for all to public using (false) with check (false);
