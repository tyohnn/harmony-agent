-- 「항상 허용」의 규칙(2026-11-11, docs/decisions/2026-11-11-차례는-작업-폴더의-설정을-읽지-않고-항상-허용은-장부에-자리와-사람마다-둔다.md).
--
-- permission_rule   사람이 승인 카드에서 「항상 허용」으로 답한 허용 규칙. (조직, 자리, 허락한 사람, 규칙)마다 한 줄이다.
--                   그 사람이 같은 자리에서 시작한 다음 차례의 설정에 싣는다. 작업 폴더의 .claude/settings.local.json 은 더 읽지 않는다.
--
-- ⚠ seat 는 실행기의 자리 이름이다(<배포>/dm:<사람> · <배포>/team:<팀> · <배포>/project:<프로젝트>, 배포 없는 세션은 session/<세션>). 외래 키가 아니다.
--    배포는 지우지 않고 보관만 하므로 배포의 자리에 적은 줄은 남고, 배포 없는 세션의 자리는 그 세션을 지울 때 커널이 함께 지운다.
-- ⚠ user_id 는 외래 키를 걸지 않는다(browser_host 와 같은 까닭). 로컬 계정과 Supabase Auth 의 사람이 같은 칸을 쓴다.
-- ⚠ rule_content 가 빈 글이면 그 도구의 호출 모두다. 글자 수의 상한은 코드의 RULE_LIMITS(packages/agents/src/permission-rule.ts)와 짝이다.
--    한쪽을 고치면 다른 쪽도 함께 고친다.
-- ⚠ 규칙 글이 길어 btree 의 줄 크기를 넘을 수 있어, 한 줄뿐이라는 규칙은 규칙 글의 md5 를 넣은 유일 색인이 지킨다.
-- ⚠ RLS 는 모두 거절이다(20261104000002 와 같은 모양). 표는 서버(커널)만 service_role 로 읽고 쓰며, 어느 차례에 싣는지는 커널이 정한다.

create table os.permission_rule
(
    tenant_id uuid not null references os.tenant (id) on delete cascade,
    seat text not null check (seat <> ''),
    user_id uuid not null,
    tool_name text not null constraint permission_rule_tool_check check (tool_name <> '' and char_length(tool_name) <= 200),
    rule_content text not null default '' constraint permission_rule_content_check check (char_length(rule_content) <= 2000),
    created_at timestamptz not null
);

create unique index permission_rule_once_idx on os.permission_rule (tenant_id, seat, user_id, tool_name, md5(rule_content));

alter table os.permission_rule enable row level security;
revoke all on os.permission_rule from anon, authenticated;
grant select, insert, update, delete on os.permission_rule to service_role;
create policy permission_rule_deny_all on os.permission_rule as restrictive for all to public using (false) with check (false);
