import type { PermissionRule, PermissionRuleStore, StoredPermissionRule } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 「항상 허용」 규칙(`os.permission_rule`, `20261111001000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기와 커널이 정한다.
 * ⚠ 규칙 텍스트가 없는 규칙은 빈 텍스트로 적는다(`rule_content` 의 기본값). 읽을 때 빈 텍스트는 규칙 텍스트가 없는 것으로 실행한다.
 * ⚠ 같은 규칙을 다시 적어도 유일 색인(`permission_rule_once_idx`)에 걸려 한 줄이고, 처음 적은 때가 남는다.
 * ⚠ 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 그런 사람은 줄이 있을 수 없으므로 적지 않고 빈 목록으로 답한다.
 */
interface RuleRow
{
    tool_name: string;
    rule_content: string;
}

interface StoredRow extends RuleRow
{
    seat: string;
    created_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRule = (row: RuleRow): PermissionRule => (row.rule_content === "" ? { toolName: row.tool_name } : { toolName: row.tool_name, ruleContent: row.rule_content });

export const postgresPermissionRules = ({ rows }: Database): PermissionRuleStore => ({
    rememberPermissionRules: async (tenantId, seat, userId, rules, now) =>
    {
        if (rules.length === 0 || !UUID.test(userId))
        {
            return;
        }

        await rows(
            `insert into os.permission_rule (tenant_id, seat, user_id, tool_name, rule_content, created_at)
             select $1, $2, $3, rule.tool_name, rule.rule_content, $6
             from unnest($4::text[], $5::text[]) as rule (tool_name, rule_content)
             on conflict do nothing`,
            [tenantId, seat, userId, rules.map((rule) => rule.toolName), rules.map((rule) => rule.ruleContent ?? ""), now],
        );
    },
    listPermissionRules: async (tenantId, seat, userId) =>
        (UUID.test(userId)
            ? await rows<RuleRow>("select tool_name, rule_content from os.permission_rule where tenant_id = $1 and seat = $2 and user_id = $3 order by created_at, tool_name, rule_content", [tenantId, seat, userId])
            : []).map(toRule),
    forgetPermissionRules: async (tenantId, seat) =>
        (await rows<{ tool_name: string }>("delete from os.permission_rule where tenant_id = $1 and seat = $2 returning tool_name", [tenantId, seat])).length,
    listPersonPermissionRules: async (tenantId, userId) =>
        (UUID.test(userId)
            ? await rows<StoredRow>("select seat, tool_name, rule_content, created_at from os.permission_rule where tenant_id = $1 and user_id = $2 order by created_at, seat, tool_name, rule_content", [tenantId, userId])
            : []).map((row): StoredPermissionRule => ({ tenantId, seat: row.seat, userId, ...toRule(row), createdAt: iso(row.created_at) })),
    // ⚠ 규칙 텍스트는 유일 색인처럼 md5 로 비교한다. 같은 텍스트면 같은 줄이다
    forgetPermissionRule: async (tenantId, seat, userId, rule) =>
        UUID.test(userId)
        && (await rows<{ tool_name: string }>(
            "delete from os.permission_rule where tenant_id = $1 and seat = $2 and user_id = $3 and tool_name = $4 and md5(rule_content) = md5($5) returning tool_name",
            [tenantId, seat, userId, rule.toolName, rule.ruleContent ?? ""],
        )).length > 0,
    forgetPersonPermissionRules: async (tenantId, userId) =>
        (UUID.test(userId) ? await rows<{ tool_name: string }>("delete from os.permission_rule where tenant_id = $1 and user_id = $2 returning tool_name", [tenantId, userId]) : []).length,
});
