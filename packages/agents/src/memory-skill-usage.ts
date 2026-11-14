import type { LedgerState } from "./ledger";
import type { SkillUsage, SkillUsageStore } from "./store-skill-usage";

/** 메모리 DB 의 스킬 호출 한 줄. Postgres 의 `os.skill_call` 과 같은 칸이다 */
export interface StoredSkillCall
{
    readonly id: string;
    readonly tenantId: string;
    readonly skill: string;
    readonly userId?: string;
    readonly at: string;
}

/** 메모리 DB 의 스킬 호출 기록. 번호가 겹치면 두 번 적지 않는다(Postgres 의 기본 키와 같다) */
export const memorySkillUsage = (state: LedgerState, save: () => void): SkillUsageStore => ({
    recordSkillCall: async (tenantId, call) =>
    {
        if (state.skillCalls.some((each) => each.id === call.id))
        {
            return;
        }

        state.skillCalls.push({ id: call.id, tenantId, skill: call.skill, ...(call.userId === undefined ? {} : { userId: call.userId }), at: call.at });
        save();
    },
    skillUsage: async (tenantId, skills, since) =>
    {
        const out: Record<string, SkillUsage> = {};

        for (const skill of skills)
        {
            const calls = state.skillCalls.filter((each) => each.tenantId === tenantId && each.skill === skill && each.at >= since);

            if (calls.length > 0)
            {
                out[skill] = { adopters: new Set(calls.flatMap((each) => (each.userId === undefined ? [] : [each.userId]))).size, runs: calls.length };
            }
        }

        return out;
    },
    skillPopularity: async (since) =>
    {
        const out: Record<string, number> = {};

        for (const call of state.skillCalls)
        {
            if (call.skill.startsWith("app:") && call.at >= since)
            {
                out[call.skill] = (out[call.skill] ?? 0) + 1;
            }
        }

        return out;
    },
});
