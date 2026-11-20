import { inTenant, ofTenant, type LedgerState, type StoredProject } from "./ledger";
import type { Project, Store } from "./store";
import { sameActor, visibilityOf } from "./team";

export type ProjectLedger = Pick<Store, "createProject" | "ensureDefaultProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator" | "removeFromProject">;

/**
 * 메모리 DB 의 프로젝트와 코디네이터에게 한 말, 그리고 참여한 팀 · 연 팀 · 코디네이터 · 초대(10단계).
 *
 * ⚠ 참여한 팀과 초대는 프로젝트 행 밖의 표에 두고 읽을 때 붙인다. 옛 DB 의 프로젝트 행이 그대로 읽히게 하려는 것이다(`ledger.ts`).
 */
export const memoryProjects = (state: LedgerState, save: () => void): ProjectLedger =>
{
    const withStaffing = (row: StoredProject): Project => ({
        ...structuredClone(row),
        visibility: visibilityOf(row),
        teamIds: [...(state.projectTeams[row.id] ?? [])],
        invitees: structuredClone(state.invitees[row.id] ?? []),
    });

    const projectOf = (tenantId: string, id: string): Project | undefined =>
    {
        const found = ofTenant(state.projects, tenantId, id);

        return found === undefined ? undefined : withStaffing(found);
    };

    const replace = (id: string, next: StoredProject): void =>
    {
        state.projects[id] = next;
        save();
    };

    return {
        createProject: async (tenantId, project) =>
        {
            const teamIds = [...new Set(project.teamIds ?? [])];
            const teamsHere = teamIds.every((teamId) => ofTenant(state.teams, tenantId, teamId) !== undefined);
            const originHere = project.originTeamId === undefined || teamIds.includes(project.originTeamId);
            const coordinatorHere = inTenant(state, tenantId, project.coordinator);
            const makerHere = inTenant(state, tenantId, { type: "user", userId: project.createdBy });

            if (!teamsHere || !originHere || !coordinatorHere || !makerHere)
            {
                return undefined;
            }

            const { teamIds: _teams, ...row } = project;

            state.projects[project.id] = { ...row, tenantId, messages: [], visibility: project.visibility ?? "public" };
            state.projectTeams[project.id] = teamIds;
            state.invitees[project.id] = [];
            save();

            return projectOf(tenantId, project.id);
        },
        ensureDefaultProject: async (tenantId, project) =>
        {
            const found = Object.values(state.projects).find((row) => row.tenantId === tenantId && row.isDefault === true && row.createdBy === project.createdBy);

            if (found !== undefined)
            {
                return withStaffing(found);
            }

            if (!inTenant(state, tenantId, project.coordinator) || !inTenant(state, tenantId, { type: "user", userId: project.createdBy }))
            {
                return undefined;
            }

            state.projects[project.id] = { ...project, tenantId, messages: [], visibility: project.visibility ?? "public", isDefault: true };
            state.projectTeams[project.id] = [];
            state.invitees[project.id] = [];
            save();

            return projectOf(tenantId, project.id);
        },
        getProject: async (tenantId, id) => projectOf(tenantId, id),
        listProjects: async (tenantId) =>
            Object.values(state.projects).filter((row) => row.tenantId === tenantId).sort((left, right) => right.createdAt.localeCompare(left.createdAt)).map(withStaffing),
        updateProject: async (tenantId, id, patch) =>
        {
            const found = ofTenant(state.projects, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            replace(id, {
                ...found,
                ...(patch.name === undefined ? {} : { name: patch.name }),
                ...(patch.pinned === undefined ? {} : { pinned: patch.pinned }),
                ...(patch.purpose === undefined ? {} : { purpose: patch.purpose }),
                ...(patch.rules === undefined ? {} : { rules: [...patch.rules] }),
            });

            return projectOf(tenantId, id);
        },
        addProjectMessage: async (tenantId, projectId, message) =>
        {
            const found = ofTenant(state.projects, tenantId, projectId);

            if (found === undefined)
            {
                return undefined;
            }

            replace(projectId, { ...found, messages: [...found.messages, { ...message }] });

            return projectOf(tenantId, projectId);
        },
        inviteToProject: async (tenantId, projectId, invitee, now) =>
        {
            if (ofTenant(state.projects, tenantId, projectId) === undefined || !inTenant(state, tenantId, invitee))
            {
                return undefined;
            }

            const invited = state.invitees[projectId] ?? [];

            if (!invited.some((row) => sameActor(row, invitee)))
            {
                state.invitees[projectId] = [...invited, { ...invitee, invitedAt: now }];
                save();
            }

            return projectOf(tenantId, projectId);
        },
        setProjectCoordinator: async (tenantId, projectId, coordinator) =>
        {
            const found = ofTenant(state.projects, tenantId, projectId);

            if (found === undefined || !inTenant(state, tenantId, coordinator))
            {
                return undefined;
            }

            replace(projectId, { ...found, coordinator: { type: "instance", instanceId: coordinator.instanceId } });

            return projectOf(tenantId, projectId);
        },
        removeFromProject: async (tenantId, projectId, agent) =>
        {
            if (ofTenant(state.projects, tenantId, projectId) === undefined)
            {
                return undefined;
            }

            // ⚠ 그 에이전트의 트리거 줄과 그 비밀 · 실행 기록도 함께 지운다. Postgres 는 외래 키의 cascade 가 같은 일을 한다
            const gone = new Set(Object.values(state.projectTriggers).filter((row) => row.projectId === projectId && row.instanceId === agent.instanceId).map((row) => row.id));

            state.invitees[projectId] = (state.invitees[projectId] ?? []).filter((row) => !sameActor(row, agent));
            state.projectTriggers = Object.fromEntries(Object.entries(state.projectTriggers).filter(([id]) => !gone.has(id)));
            state.triggerSecrets = Object.fromEntries(Object.entries(state.triggerSecrets).filter(([id]) => !gone.has(id)));
            state.triggerRuns = state.triggerRuns.filter((row) => !gone.has(row.triggerId));
            save();

            return projectOf(tenantId, projectId);
        },
    };
};
