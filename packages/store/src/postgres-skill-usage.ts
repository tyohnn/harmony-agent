import type { SkillUsageStore } from "@os-playground/agents";

import type { Database } from "./postgres-db";

/**
 * Postgres DB 의 스킬 호출 기록(`os.skill_call`, `20261110002000`). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 DB 에 펼친다.
 *
 * ⚠ 조직별 질의는 모두 tenant_id 로 좁힌다. `skillPopularity` 만 조직을 가로지르고 `app:` 키의 호출 수 합만 낸다.
 * ⚠ 사람의 번호가 uuid 꼴이 아니면 Postgres 가 던진다. 적기 전에 걸러 사람 없이 적는다.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface UsageRow
{
    skill: string;
    adopters: string;
    runs: string;
}

interface PopularRow
{
    skill: string;
    runs: string;
}

export const postgresSkillUsage = ({ rows }: Database): SkillUsageStore => ({
    recordSkillCall: async (tenantId, call) =>
    {
        await rows(
            "insert into os.skill_call (id, tenant_id, skill, user_id, called_at) values ($1, $2, $3, $4, $5) on conflict (id) do nothing",
            [call.id, tenantId, call.skill, call.userId !== undefined && UUID.test(call.userId) ? call.userId : null, call.at],
        );
    },
    skillUsage: async (tenantId, skills, since) =>
    {
        if (skills.length === 0)
        {
            return {};
        }

        const found = await rows<UsageRow>(
            "select skill, count(distinct user_id) as adopters, count(*) as runs from os.skill_call where tenant_id = $1 and skill = any($2::text[]) and called_at >= $3 group by skill",
            [tenantId, [...skills], since],
        );

        return Object.fromEntries(found.map((row) => [row.skill, { adopters: Number(row.adopters), runs: Number(row.runs) }]));
    },
    skillPopularity: async (since) =>
    {
        const found = await rows<PopularRow>("select skill, count(*) as runs from os.skill_call where skill like 'app:%' and called_at >= $1 group by skill", [since]);

        return Object.fromEntries(found.map((row) => [row.skill, Number(row.runs)]));
    },
});
