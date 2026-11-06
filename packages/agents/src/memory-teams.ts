import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";
import { sameActor, visibilityOf, type Member, type Team } from "./team";
import { pickSlug } from "./team-slug";

export type TeamLedger = Pick<Store, "ensureMember" | "listMembers" | "createTeam" | "getTeam" | "listTeams" | "addTeamMember" | "removeTeamMember" | "setTeamLead" | "setTeamPurpose">;

/**
 * 메모리 장부의 조직의 사람과 팀(10단계).
 *
 * ⚠ 슬러그는 만들 때 조직 안의 팀을 보고 한 번 짓는다(`pickSlug`, 이름 + 팀 번호의 앞 여섯 자). 그 뒤로는 바꾸지 않는다.
 * ⚠ 팀장은 그 팀의 에이전트 팀원 가운데 하나다. 팀장을 팀에서 빼면 팀장 자리가 빈다. Postgres 에서는 팀장 칸이 팀원 행을
 *    가리키는 외래 키가 같은 규칙을 지킨다.
 */
export const memoryTeams = (state: LedgerState, save: () => void): TeamLedger =>
{
    /** 12b 전의 줄은 공개 여부가 없어 공개로 읽는다 */
    const read = (row: Team): Team => ({ ...structuredClone(row), visibility: visibilityOf(row) });

    const teamOf = (tenantId: string, id: string): Team | undefined =>
    {
        const found = ofTenant(state.teams, tenantId, id);

        return found === undefined ? undefined : read(found);
    };

    const replace = (next: Team): Team =>
    {
        state.teams[next.id] = next;
        save();

        return read(next);
    };

    return {
        ensureMember: async (tenantId, member) =>
        {
            const record: Member = { ...member, tenantId };

            state.members[tenantId] = { ...(state.members[tenantId] ?? {}), [member.userId]: record };
            save();

            return { ...record };
        },
        listMembers: async (tenantId) => Object.values(state.members[tenantId] ?? {}).sort((left, right) => left.userId.localeCompare(right.userId)).map((member) => ({ ...member })),

        createTeam: async (tenantId, team) =>
        {
            const taken = Object.values(state.teams).filter((row) => row.tenantId === tenantId).map((row) => row.slug);

            return replace({ ...team, tenantId, slug: pickSlug(team.name, team.id, taken), members: [], visibility: team.visibility ?? "public" });
        },
        getTeam: async (tenantId, id) => teamOf(tenantId, id),
        listTeams: async (tenantId) =>
            Object.values(state.teams).filter((team) => team.tenantId === tenantId).sort((left, right) => left.createdAt.localeCompare(right.createdAt)).map(read),
        addTeamMember: async (tenantId, teamId, member, now) =>
        {
            const found = ofTenant(state.teams, tenantId, teamId);

            if (found === undefined || !inTenant(state, tenantId, member))
            {
                return undefined;
            }

            return found.members.some((row) => sameActor(row, member)) ? read(found) : replace({ ...found, members: [...found.members, { ...member, joinedAt: now }] });
        },
        removeTeamMember: async (tenantId, teamId, member) =>
        {
            const found = ofTenant(state.teams, tenantId, teamId);

            if (found === undefined)
            {
                return undefined;
            }

            const { leadInstanceId, ...rest } = found;
            const members = found.members.filter((row) => !sameActor(row, member));
            const leaving = member.type === "instance" && member.instanceId === leadInstanceId;

            return replace({ ...rest, members, ...(leadInstanceId === undefined || leaving ? {} : { leadInstanceId }) });
        },
        setTeamLead: async (tenantId, teamId, instanceId) =>
        {
            const found = ofTenant(state.teams, tenantId, teamId);

            if (found === undefined || (instanceId !== null && !found.members.some((row) => row.type === "instance" && row.instanceId === instanceId)))
            {
                return undefined;
            }

            const { leadInstanceId: _previous, ...rest } = found;

            return replace(instanceId === null ? rest : { ...rest, leadInstanceId: instanceId });
        },
        setTeamPurpose: async (tenantId, teamId, purpose) =>
        {
            const found = ofTenant(state.teams, tenantId, teamId);

            return found === undefined ? undefined : replace({ ...found, purpose });
        },
    };
};
