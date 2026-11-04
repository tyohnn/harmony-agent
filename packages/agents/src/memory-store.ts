import type { RecordingEntry } from "@os-playground/session";

import { updateOutcome, type Agent, type AgentVersion } from "./definition";
import type { Memory, MemoryStore, MemoryVersion } from "./memory";
import type { Instance, Project, SessionRecord, Store, Tenant } from "./store";

/**
 * 메모리 장부. 계약 테스트의 기준이자 커널 테스트의 장부다.
 *
 * ⚠ 밖으로 내주는 값은 늘 새 객체다. 받은 쪽이 고쳐도 장부가 바뀌지 않는다.
 * ⚠ 파일 장부는 이 장부에 갈고리(`LedgerHooks`)를 걸어 만든다. 바뀔 때마다 상태 전체를 저장하고, 사건만 따로 덧붙여 둔다.
 *    그래서 상태는 JSON 으로 그대로 옮길 수 있는 모양(객체와 배열)이다.
 */
export interface LedgerState
{
    tenants: Record<string, Tenant>;
    sessions: Record<string, SessionRecord>;
    projects: Record<string, Project>;
    agents: Record<string, Agent>;
    versions: Record<string, Array<AgentVersion>>;
    instances: Record<string, Instance>;
    memoryStores: Record<string, MemoryStore>;
    memories: Record<string, Record<string, Memory>>;
    memoryLog: Record<string, Array<MemoryVersion>>;
}

export interface LedgerHooks
{
    readonly save: (state: LedgerState) => void;
    readonly appendEvent: (sessionId: string, entry: RecordingEntry) => void;
    readonly readEvents: (sessionId: string) => ReadonlyArray<RecordingEntry>;
    readonly removeEvents: (sessionId: string) => void;
}

export const emptyLedger = (): LedgerState => ({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {} });

const newestFirst = (left: SessionRecord, right: SessionRecord): number => right.updatedAt.localeCompare(left.updatedAt);

const inMemoryEvents = (): Omit<LedgerHooks, "save"> =>
{
    const events = new Map<string, Array<RecordingEntry>>();

    return {
        appendEvent: (sessionId, entry) => events.set(sessionId, [...(events.get(sessionId) ?? []), structuredClone(entry)]),
        readEvents: (sessionId) => structuredClone(events.get(sessionId) ?? []),
        removeEvents: (sessionId) => events.delete(sessionId),
    };
};

export const memoryStore = (state: LedgerState = emptyLedger(), hooks: LedgerHooks = { save: () => undefined, ...inMemoryEvents() }): Store =>
{
    const save = (): void => hooks.save(state);

    const ofTenant = <T extends { readonly tenantId: string }>(table: Record<string, T>, tenantId: string, id: string): T | undefined =>
    {
        const found = table[id];

        return found?.tenantId === tenantId ? found : undefined;
    };

    const sessionOf = (tenantId: string, id: string): SessionRecord | undefined => ofTenant(state.sessions, tenantId, id);

    return {
        kind: "memory",
        ensureTenant: async (tenant) =>
        {
            state.tenants[tenant.id] = { ...tenant };
            save();
        },

        createSession: async (session) =>
        {
            const record: SessionRecord = { ...session, archived: false, pinned: session.pinned ?? false, updatedAt: session.createdAt };

            state.sessions[record.id] = record;
            save();

            return { ...record };
        },
        getSession: async (tenantId, id) =>
        {
            const found = sessionOf(tenantId, id);

            return found === undefined ? undefined : { ...found };
        },
        listSessions: async (tenantId, filter = {}) =>
            Object.values(state.sessions)
                .filter((row) => row.tenantId === tenantId && row.archived === (filter.archived ?? false))
                .filter((row) => filter.projectId === undefined || row.projectId === filter.projectId)
                .filter((row) => filter.instanceId === undefined || row.instanceId === filter.instanceId)
                .sort(newestFirst)
                .map((row) => ({ ...row })),
        updateSession: async (tenantId, id, patch, now) =>
        {
            const found = sessionOf(tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            const next: SessionRecord = {
                ...found,
                ...(patch.title === undefined ? {} : { title: patch.title }),
                ...(patch.archived === undefined ? {} : { archived: patch.archived }),
                ...(patch.pinned === undefined ? {} : { pinned: patch.pinned }),
                updatedAt: now,
            };

            state.sessions[id] = next;
            save();

            return { ...next };
        },
        deleteSession: async (tenantId, id) =>
        {
            if (sessionOf(tenantId, id) === undefined)
            {
                return false;
            }

            delete state.sessions[id];
            hooks.removeEvents(id);
            save();

            return true;
        },
        appendEvent: async (sessionId, entry, now) =>
        {
            const found = state.sessions[sessionId];

            if (found === undefined)
            {
                return;
            }

            hooks.appendEvent(sessionId, entry);
            state.sessions[sessionId] = { ...found, updatedAt: now };
            save();
        },
        readEvents: async (sessionId) => (state.sessions[sessionId] === undefined ? [] : [...hooks.readEvents(sessionId)]),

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

        createAgent: async (tenantId, agent) =>
        {
            const record: Agent = { id: agent.id, tenantId, version: 1, config: structuredClone(agent.config), createdAt: agent.now, updatedAt: agent.now, archived: false };

            state.agents[record.id] = record;
            state.versions[record.id] = [{ agentId: record.id, version: 1, config: structuredClone(agent.config), createdAt: agent.now }];
            save();

            return structuredClone(record);
        },
        updateAgent: async (tenantId, id, config, now, expectedVersion) =>
        {
            const found = ofTenant(state.agents, tenantId, id);
            const history = state.versions[id] ?? [];
            const current = history.at(-1);

            if (found === undefined || current === undefined)
            {
                return undefined;
            }

            const outcome = updateOutcome(current, config, expectedVersion);

            if (outcome.kind === "conflict")
            {
                return "conflict";
            }

            if (outcome.kind === "unchanged")
            {
                return structuredClone(found);
            }

            const next: Agent = { ...found, version: outcome.version, config: structuredClone(config), updatedAt: now };

            state.versions[id] = [...history, { agentId: id, version: outcome.version, config: structuredClone(config), createdAt: now }];
            state.agents[id] = next;
            save();

            return structuredClone(next);
        },
        getAgent: async (tenantId, id) =>
        {
            const found = ofTenant(state.agents, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        getAgentVersion: async (tenantId, id, version) =>
            ofTenant(state.agents, tenantId, id) === undefined ? undefined : structuredClone(state.versions[id]?.find((row) => row.version === version)),
        listAgents: async (tenantId) => Object.values(state.agents).filter((row) => row.tenantId === tenantId).map((row) => structuredClone(row)),
        listAgentVersions: async (tenantId, id) => (ofTenant(state.agents, tenantId, id) === undefined ? [] : structuredClone(state.versions[id] ?? [])),

        hire: async (tenantId, instance) =>
        {
            if (ofTenant(state.agents, tenantId, instance.agentId) === undefined || ofTenant(state.memoryStores, tenantId, instance.memoryStoreId) === undefined)
            {
                return undefined;
            }

            const record: Instance = { ...instance, tenantId };

            state.instances[record.id] = record;
            save();

            return { ...record };
        },
        getInstance: async (tenantId, id) =>
        {
            const found = ofTenant(state.instances, tenantId, id);

            return found === undefined ? undefined : { ...found };
        },
        listInstances: async (tenantId, agentId) =>
            Object.values(state.instances).filter((row) => row.tenantId === tenantId && (agentId === undefined || row.agentId === agentId)).map((row) => ({ ...row })),

        createMemoryStore: async (tenantId, store) =>
        {
            const record: MemoryStore = { ...store, tenantId };

            state.memoryStores[record.id] = record;
            state.memories[record.id] = {};
            state.memoryLog[record.id] = [];
            save();

            return { ...record };
        },
        getMemoryStore: async (tenantId, id) =>
        {
            const found = ofTenant(state.memoryStores, tenantId, id);

            return found === undefined ? undefined : { ...found };
        },
        listMemories: async (tenantId, storeId) =>
            ofTenant(state.memoryStores, tenantId, storeId) === undefined
                ? []
                : Object.values(state.memories[storeId] ?? {}).sort((left, right) => left.path.localeCompare(right.path)).map((row) => ({ ...row })),
        writeMemory: async (tenantId, storeId, change) =>
        {
            const files = state.memories[storeId];

            if (ofTenant(state.memoryStores, tenantId, storeId) === undefined || files === undefined)
            {
                return undefined;
            }

            const before = files[change.path];

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return undefined;
            }

            const version: MemoryVersion = {
                id: change.id,
                storeId,
                path: change.path,
                operation: change.content === null ? "deleted" : before === undefined ? "created" : "modified",
                content: change.content,
                actor: change.actor,
                createdAt: change.now,
            };

            if (change.content === null)
            {
                delete files[change.path];
            }
            else
            {
                files[change.path] = { storeId, path: change.path, content: change.content, updatedAt: change.now };
            }

            state.memoryLog[storeId] = [...(state.memoryLog[storeId] ?? []), version];
            save();

            return { ...version };
        },
        memoryVersions: async (tenantId, storeId, path) =>
            ofTenant(state.memoryStores, tenantId, storeId) === undefined
                ? []
                : (state.memoryLog[storeId] ?? []).filter((version) => path === undefined || version.path === path).map((version) => ({ ...version })),
    };
};
