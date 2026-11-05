import { ofTenant, type LedgerState } from "./ledger";
import type { Project, Store } from "./store";

export type ProjectLedger = Pick<Store, "createProject" | "getProject" | "listProjects" | "updateProject" | "addProjectMessage">;

/** 메모리 장부의 프로젝트와 코디네이터에게 한 말 */
export const memoryProjects = (state: LedgerState, save: () => void): ProjectLedger => ({
    createProject: async (tenantId, project) =>
    {
        const record: Project = { ...project, tenantId, messages: [] };

        state.projects[record.id] = record;
        save();

        return { ...record };
    },
    getProject: async (tenantId, id) =>
    {
        const found = ofTenant(state.projects, tenantId, id);

        return found === undefined ? undefined : { ...found, messages: [...found.messages] };
    },
    listProjects: async (tenantId) =>
        Object.values(state.projects).filter((row) => row.tenantId === tenantId).sort((left, right) => right.createdAt.localeCompare(left.createdAt)).map((row) => ({ ...row })),
    updateProject: async (tenantId, id, patch) =>
    {
        const found = ofTenant(state.projects, tenantId, id);

        if (found === undefined)
        {
            return undefined;
        }

        const next: Project = { ...found, ...(patch.name === undefined ? {} : { name: patch.name }), ...(patch.pinned === undefined ? {} : { pinned: patch.pinned }) };

        state.projects[id] = next;
        save();

        return { ...next };
    },
    addProjectMessage: async (tenantId, projectId, message) =>
    {
        const found = ofTenant(state.projects, tenantId, projectId);

        if (found === undefined)
        {
            return undefined;
        }

        const next: Project = { ...found, messages: [...found.messages, { ...message }] };

        state.projects[projectId] = next;
        save();

        return { ...next };
    },
});
