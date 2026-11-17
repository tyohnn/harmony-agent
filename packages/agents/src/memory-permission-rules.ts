import type { LedgerState } from "./ledger";
import type { PermissionRule } from "./permission-rule";
import type { PermissionRuleStore, StoredPermissionRule } from "./store-permission-rules";

/**
 * 메모리 DB 의 「항상 허용」 규칙(2026-11-11). 키는 (조직, 자리, 사람, 도구 이름, 규칙 텍스트)이라 Postgres 의 유일 색인
 * `permission_rule_once_idx` 와 같은 규칙이다. 규칙 텍스트가 없는 줄은 빈 텍스트로 비교한다.
 */
const keyOf = (tenantId: string, seat: string, userId: string, rule: PermissionRule): string => JSON.stringify([tenantId, seat, userId, rule.toolName, rule.ruleContent ?? ""]);

const ruleOf = (row: PermissionRule): PermissionRule => (row.ruleContent === undefined ? { toolName: row.toolName } : { toolName: row.toolName, ruleContent: row.ruleContent });

const ordered = (a: StoredPermissionRule, b: StoredPermissionRule): number =>
    a.createdAt.localeCompare(b.createdAt) || a.seat.localeCompare(b.seat) || a.toolName.localeCompare(b.toolName) || (a.ruleContent ?? "").localeCompare(b.ruleContent ?? "");

const stored = (row: StoredPermissionRule): StoredPermissionRule => ({ tenantId: row.tenantId, seat: row.seat, userId: row.userId, ...ruleOf(row), createdAt: row.createdAt });

export const memoryPermissionRules = (state: LedgerState, save: () => void): PermissionRuleStore =>
{
    const forget = (keep: (row: StoredPermissionRule) => boolean): number =>
    {
        const keys = Object.entries(state.permissionRules).filter(([, row]) => !keep(row)).map(([key]) => key);

        for (const key of keys)
        {
            delete state.permissionRules[key];
        }

        if (keys.length > 0)
        {
            save();
        }

        return keys.length;
    };

    return {
        rememberPermissionRules: async (tenantId, seat, userId, rules, now) =>
        {
            const fresh = rules.filter((rule) => state.permissionRules[keyOf(tenantId, seat, userId, rule)] === undefined);

            for (const rule of fresh)
            {
                state.permissionRules[keyOf(tenantId, seat, userId, rule)] = { tenantId, seat, userId, toolName: rule.toolName, ...(rule.ruleContent === undefined ? {} : { ruleContent: rule.ruleContent }), createdAt: now };
            }

            if (fresh.length > 0)
            {
                save();
            }
        },
        listPermissionRules: async (tenantId, seat, userId) =>
            Object.values(state.permissionRules).filter((row) => row.tenantId === tenantId && row.seat === seat && row.userId === userId).sort(ordered).map(ruleOf),
        forgetPermissionRules: async (tenantId, seat) => forget((row) => !(row.tenantId === tenantId && row.seat === seat)),
        listPersonPermissionRules: async (tenantId, userId) =>
            Object.values(state.permissionRules).filter((row) => row.tenantId === tenantId && row.userId === userId).sort(ordered).map(stored),
        forgetPermissionRule: async (tenantId, seat, userId, rule) =>
        {
            const key = keyOf(tenantId, seat, userId, rule);

            return forget((row) => keyOf(row.tenantId, row.seat, row.userId, row) !== key) > 0;
        },
        forgetPersonPermissionRules: async (tenantId, userId) => forget((row) => !(row.tenantId === tenantId && row.userId === userId)),
    };
};
