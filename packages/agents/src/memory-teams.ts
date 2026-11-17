import { inTenant, ofTenant, type LedgerState } from "./ledger";
import type { Store } from "./store";
import { EVERYONE_TEAM_NAME, isEveryoneTeam, sameActor, teamRemoval, visibilityOf, type Member, type Team } from "./team";
import { pickSlug } from "./team-slug";

export type TeamLedger = Pick<Store, "ensureMember" | "listMembers" | "createTeam" | "getTeam" | "listTeams" | "addTeamMember" | "removeTeamMember" | "setTeamLead" | "setTeamPurpose">;

/**
 * 메모리 DB 의 조직의 사람과 팀(10단계).
 *
 * ⚠ 슬러그는 만들 때 조직 안의 팀을 보고 한 번 짓는다(`pickSlug`, 이름 + 팀 번호의 앞 여섯 자). 그 뒤로는 바꾸지 않는다.
 * ⚠ 팀장은 그 팀의 에이전트 팀원 가운데 하나다. 팀장을 팀에서 빼면 팀장 자리가 빈다. Postgres 에서는 팀장 칸이 팀원 행을
 *    가리키는 외래 키가 같은 규칙을 지킨다.
 * ⚠ 사람을 세우면 그 조직의 「전체」 팀에 넣는다(`ensureEveryoneTeam`). 「전체」 팀의 사람은 `removeTeamMember` 로 빠지지 않는다.
 */
const slugsOf = (state: LedgerState, tenantId: string): ReadonlyArray<string> => Object.values(state.teams).filter((row) => row.tenantId === tenantId).map((row) => row.slug);

/** 시각을 받지 못했을 때 「전체」 팀과 그 팀원에 적는 때. 도메인 패키지는 시각을 직접 읽지 않으므로 맨 앞의 때로 적는다 */
export const LEDGER_EPOCH = "1970-01-01T00:00:00.000Z";

/**
 * 그 조직의 「전체」 팀을 세우고 조직의 사람을 모두 그 팀원으로 둔다. 이미 있으면 빠진 사람만 더한다. 조직을 세울 때와 사람을 세울 때 호출한다.
 *
 * ⚠ 이 규칙 전에 쌓인 파일 DB 도 조직을 세울 때(셸이 실행될 때) 여기서 채운다. Postgres 는 마이그레이션이 채운다.
 */
export const ensureEveryoneTeam = (state: LedgerState, tenantId: string, now: string = LEDGER_EPOCH): Team =>
{
    const found = Object.values(state.teams).find((row) => row.tenantId === tenantId && isEveryoneTeam(row));
    const id = found?.id ?? crypto.randomUUID();
    const team: Team = found ?? { id, tenantId, name: EVERYONE_TEAM_NAME, slug: pickSlug(EVERYONE_TEAM_NAME, id, slugsOf(state, tenantId)), members: [], visibility: "public", everyone: true, createdAt: now };
    const missing = Object.values(state.members[tenantId] ?? {}).filter((member) => !team.members.some((row) => row.type === "user" && row.userId === member.userId));
    const next: Team = { ...team, members: [...team.members, ...missing.map((member) => ({ type: "user" as const, userId: member.userId, joinedAt: now }))] };

    state.teams[id] = next;

    return next;
};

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
        ensureMember: async (tenantId, member, now) =>
        {
            const record: Member = { ...member, tenantId };

            state.members[tenantId] = { ...(state.members[tenantId] ?? {}), [member.userId]: record };
            ensureEveryoneTeam(state, tenantId, now);
            save();

            return { ...record };
        },
        listMembers: async (tenantId) => Object.values(state.members[tenantId] ?? {}).sort((left, right) => left.userId.localeCompare(right.userId)).map((member) => ({ ...member })),

        createTeam: async (tenantId, team) =>
        {
            return replace({ ...team, tenantId, slug: pickSlug(team.name, team.id, slugsOf(state, tenantId)), members: [], visibility: team.visibility ?? "public" });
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

            // ⚠ DB 는 「전체」 팀의 사람만 지킨다. 하모니를 빼지 않는 판정(`managed`)은 커널이 DB 를 호출하기 전에 한다
            if (teamRemoval(found, member).kind === "everyone")
            {
                return read(found);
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
