import { inTenant, ofTenant, type LedgerState, type StoredProject } from "./ledger";
import { type Project, visibilityOf } from "@os-playground/collab";
import type { Store } from "./store";
import { sameActor } from "@os-playground/org";

export type ProjectLedger = Pick<Store, "createProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator">;

/**
 * 메모리 장부의 프로젝트와 코디네이터에게 한 말, 그리고 참여한 팀 · 연 팀 · 진행 담당 · 초대(10단계).
 *
 * ⚠ 참여한 팀과 초대는 프로젝트 행 밖의 표에 두고 읽을 때 붙인다. 옛 장부의 프로젝트 행이 그대로 읽히게 하려는 것이다(`ledger.ts`).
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
            const coordinatorHere = project.coordinator === undefined || inTenant(state, tenantId, project.coordinator);

            if (!teamsHere || !originHere || !coordinatorHere)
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

            if (found === undefined || (coordinator !== null && !inTenant(state, tenantId, coordinator)))
            {
                return undefined;
            }

            const { coordinator: _previous, ...rest } = found;

            replace(projectId, coordinator === null ? rest : { ...rest, coordinator: { ...coordinator } });

            return projectOf(tenantId, projectId);
        },
    };
};
