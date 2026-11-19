/**
 * DM 시나리오가 뜨기 전에 세울 팀(`teams`, 2026-11-10). 새 조직에서만 세운다(도메인의 `decodeScenario`). 팀 채널 시나리오는 `channel.mjs` 가 따로 세운다.
 */

/** DM 시나리오의 팀(`teams`). 만든 사람(나)은 늘 팀원이고, `agent` 면 받는 고용한 에이전트도 팀원으로 더한다 */
export const addTeams = async ({ call, teams, instanceId }) =>
{
    for (const team of teams)
    {
        const made = await call("/api/teams", { method: "POST", body: JSON.stringify({ name: team.name, visibility: "public" }) });

        if (made.status >= 400)
        {
            return { ok: false, reason: `팀 ${team.name} 을 세우지 못했어요(${made.status})` };
        }

        if (team.members.includes("agent"))
        {
            const joined = await call(`/api/teams/${made.body.id}/members`, { method: "POST", body: JSON.stringify({ member: { type: "instance", instanceId } }) });

            if (joined.status >= 400)
            {
                return { ok: false, reason: `받는 이를 팀 ${team.name} 에 넣지 못했어요(${joined.status})` };
            }
        }
    }

    return { ok: true };
};
