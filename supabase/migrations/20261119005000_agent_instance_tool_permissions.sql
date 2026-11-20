-- 배포된 에이전트의 도구 권한(2026-11-18, docs/decisions/2026-11-18-에이전트-정의는-앱-하나로-도구-권한은-배포된-에이전트와-세션에서.md).
-- 도구 권한은 에이전트 정의가 아니라 배포된 에이전트가 정한다. 기본 제공 도구와 에이전트 정의에 적힌 앱의 도구마다 네 값(자동 · 늘 허용 · 늘 묻기 · 끄기)이다.
--
-- agent_instance.tool_permissions   { builtin?: { <도구>: <값> }, apps?: { <앱 번호>: { default?: <값>, tools?: { <도구>: <값> } } } }.
--                                    정한 것이 없으면 {} 이고 모두 자동이다(코드는 칸이 없는 것으로 읽는다)
--
-- ⚠ 값의 모양과 상한(이름 200자 · 500줄)은 도메인(packages/agents 의 deployment-tools.ts 의 DeploymentToolPermissions · TOOL_PERMISSION_LIMITS)이 잰다.
--   표는 객체인지만 지킨다.
-- ⚠ 에이전트 정의(os.agent_version.config)에 남은 옛 권한 칸(permission_policy)은 데이터가 없어 옮기지 않는다. 읽을 때 버린다.
-- ⚠ 새 표는 없다. RLS 는 모두 거절 그대로다(20261104000002).

alter table os.agent_instance
    add column tool_permissions jsonb not null default '{}'::jsonb
        check (jsonb_typeof(tool_permissions) = 'object');
