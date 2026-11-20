import { isManaged } from "./harmony";
import type { LedgerState } from "./ledger";

/**
 * 주인 없는 정의 · 고용한 에이전트를 걷기(2026-11-20, 정의와 고용한 에이전트는 사람의 것). 파일 DB 가 열 때마다 호출하고, Postgres 는 같은 일을
 * 마이그레이션(`20261120000000_person_agent.sql`)이 한다.
 *
 * ⚠ 걷는 줄은 만든 사람이 없는 정의(운영이 관리하는 정의, 곧 하모니는 남긴다)와 그 정의의 고용한 에이전트다. 하모니의 내부 줄은 주인이 없어도 남는다.
 * ⚠ 그 줄을 가리키던 것도 함께 걷는다: 버전 · 세션 · 팀원 줄과 팀장 · 프로젝트의 초대 · 프로젝트의 트리거와 그 비밀.
 *    프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의 초대 줄과 그 줄이 단 트리거도 걷는다(보안 리뷰 2026-11-20). 걷은 고용한 에이전트가 코디네이터인
 *    프로젝트는 그 조직의 하모니로 옮기고, 하모니가 없으면 그 프로젝트와 세션도 걷는다. 그 밖의 칸(에이전트 공간 · 채널 메시지 · 계획)은 남고
 *    읽는 쪽이 없는 번호로 다룬다(명부에 없는 고용한 에이전트의 공간은 아무도 읽지 못한다).
 * ⚠ 두 번 호출해도 같다. 걷은 줄은 다음 쓰기에서 파일에서도 사라진다.
 */
export type AgentLedgerRows = Pick<LedgerState, "agents" | "versions" | "agentInstances" | "sessions" | "projects" | "teams" | "invitees" | "projectTriggers" | "triggerSecrets">;

const keep = <T>(rows: Readonly<Record<string, T>>, kept: (row: T, key: string) => boolean): Record<string, T> =>
    Object.fromEntries(Object.entries(rows).filter(([key, row]) => kept(row, key)));

const seatOf = (projectId: string, instanceId: string): string => `${projectId}\u0000${instanceId}`;

/**
 * 프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의 프로젝트 초대 줄((프로젝트, 고용한 에이전트)). 프로젝트에는 만든 사람이 고용한 에이전트만 더한다는
 * 규칙(`canJoinProject`) 전에 들어간 줄이다. 고용한 사람이 없는 줄(하모니)은 세지 않는다
 */
const strayInvitees = (ledger: AgentLedgerRows): ReadonlySet<string> =>
    new Set(Object.entries(ledger.invitees).flatMap(([projectId, rows]) =>
    {
        const maker = ledger.projects[projectId]?.createdBy;

        return rows.flatMap((row) =>
        {
            const hirer = row.type === "instance" ? ledger.agentInstances[row.instanceId]?.hiredBy : undefined;

            return row.type === "instance" && hirer !== undefined && hirer !== maker ? [seatOf(projectId, row.instanceId)] : [];
        });
    }));

export const withOwnedAgents = (ledger: AgentLedgerRows): AgentLedgerRows =>
{
    const agents = keep(ledger.agents, (row) => (row.createdBy !== undefined && row.createdBy !== "") || isManaged(row.config));
    const doomed = new Set(Object.keys(ledger.agents).filter((key) => agents[key] === undefined));
    const stray = strayInvitees(ledger);

    if (doomed.size === 0 && stray.size === 0)
    {
        return ledger;
    }

    // ⚠ 걷는 것은 걷은 정의의 고용한 에이전트뿐이다. 정의가 파일에 없는 옛 줄은 마이그레이션처럼 그대로 둔다
    const instances = keep(ledger.agentInstances, (row) => !doomed.has(row.agentId));
    const gone = new Set(Object.keys(ledger.agentInstances).filter((key) => instances[key] === undefined));

    // 조직마다 남은 하모니의 내부 줄(보관하지 않은 것). 남은 고용한 에이전트 가운데 주인이 없는 줄이 하모니다
    const harmonyOf = new Map(Object.values(instances).filter((row) => row.hiredBy === undefined && row.status !== "archived").map((row) => [row.tenantId, row.id]));
    const projects = Object.fromEntries(Object.entries(ledger.projects).flatMap(([key, row]) =>
    {
        if (!gone.has(row.coordinator.instanceId))
        {
            return [[key, row]];
        }

        const harmony = harmonyOf.get(row.tenantId);

        return harmony === undefined ? [] : [[key, { ...row, coordinator: { type: "instance" as const, instanceId: harmony } }]];
    }));
    const triggers = keep(ledger.projectTriggers, (row) => !gone.has(row.instanceId) && projects[row.projectId] !== undefined && !stray.has(seatOf(row.projectId, row.instanceId)));

    return {
        agents,
        versions: keep(ledger.versions, (_rows, key) => agents[key] !== undefined),
        agentInstances: instances,
        sessions: keep(ledger.sessions, (row) =>
            !(row.instanceId !== undefined && gone.has(row.instanceId))
            && !(row.agentId !== undefined && doomed.has(row.agentId))
            && !(row.projectId !== undefined && projects[row.projectId] === undefined)),
        projects,
        teams: Object.fromEntries(Object.entries(ledger.teams).map(([key, team]) =>
        {
            const members = team.members.filter((member) => member.type !== "instance" || !gone.has(member.instanceId));
            const { leadInstanceId, ...rest } = team;

            return [key, { ...rest, members, ...(leadInstanceId === undefined || gone.has(leadInstanceId) ? {} : { leadInstanceId }) }];
        })),
        invitees: Object.fromEntries(Object.entries(ledger.invitees)
            .filter(([projectId]) => projects[projectId] !== undefined)
            .map(([projectId, rows]) => [projectId, rows.filter((row) => row.type !== "instance" || (!gone.has(row.instanceId) && !stray.has(seatOf(projectId, row.instanceId))))])),
        projectTriggers: triggers,
        triggerSecrets: keep(ledger.triggerSecrets, (_row, key) => triggers[key] !== undefined),
    };
};
