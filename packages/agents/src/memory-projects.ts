import { inTenant, ofTenant, type LedgerState, type StoredProject } from "./ledger";
import type { NewProject, Project, Store } from "./store";
import { sameActor, visibilityOf } from "./roster";

export type ProjectLedger = Pick<Store, "createProject" | "ensureDefaultProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage" | "inviteToProject" | "setProjectCoordinator" | "removeFromProject">;

/**
 * 메모리 DB 의 프로젝트와 코디네이터에게 한 말, 그리고 코디네이터 · 초대(10단계).
 *
 * ⚠ 초대는 프로젝트 행 밖의 표에 두고 읽을 때 붙인다. 옛 DB 의 프로젝트 행이 그대로 읽히게 하려는 것이다(`ledger.ts`).
 * ⚠ 걷은 팀의 칸(옛 줄의 `originTeamId`, 참여한 팀의 표 `projectTeams`)은 읽지 않는다(2026-11-20).
 */
export const memoryProjects = (state: LedgerState, save: () => void): ProjectLedger =>
{
    const withStaffing = (row: StoredProject): Project =>
    {
        const { originTeamId: _origin, ...rest } = structuredClone(row) as StoredProject & { readonly originTeamId?: string };

        return { ...rest, visibility: visibilityOf(row), invitees: structuredClone(state.invitees[row.id] ?? []) };
    };

    const projectOf = (tenantId: string, id: string): Project | undefined =>
    {
        const found = ofTenant(state.projects, tenantId, id);

        return found === undefined ? undefined : withStaffing(found);
    };

    /** 받은 프로젝트를 줄로. 드라이브를 어디에 두는지는 `higgs` 일 때만 칸을 둔다(칸이 없으면 native) */
    const rowOf = (tenantId: string, project: NewProject): StoredProject =>
    {
        const { driveBackend, ...rest } = project;

        return { ...rest, tenantId, messages: [], visibility: project.visibility ?? "public", ...(driveBackend === "higgs" ? { driveBackend } : {}) };
    };

    const replace = (id: string, next: StoredProject): void =>
    {
        state.projects[id] = next;
        save();
    };

    return {
        createProject: async (tenantId, project) =>
        {
            const coordinatorHere = inTenant(state, tenantId, project.coordinator);
            const makerHere = inTenant(state, tenantId, { type: "user", userId: project.createdBy });

            if (!coordinatorHere || !makerHere)
            {
                return undefined;
            }

            state.projects[project.id] = rowOf(tenantId, project);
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

            state.projects[project.id] = { ...rowOf(tenantId, project), isDefault: true };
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
