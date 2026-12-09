import type { RecordingEntry } from "@os-playground/session";

import { updateOutcome, type Agent } from "./definition";
import { managedKindOf } from "./harmony";
import type { UpkeepStore } from "./store-upkeep";
import { tenantUpkeepOf } from "./upkeep";
import { emptyLedger, ofTenant, type LedgerHooks, type LedgerState } from "./ledger";
import { ORG_MEMORY, type MemoryStore, type MemoryVersion } from "./memory";
import { memoryAppAccess } from "./memory-app-access";
import { memoryAppCredentials } from "./memory-app-credentials";
import { memoryAppInstallations } from "./memory-app-installations";
import { memoryAgenda } from "./memory-agenda";
import { memorySessionWork, newSessionTaskIssue } from "./memory-session-work";
import { memoryOrgSkills } from "./memory-org-skills";
import { memoryDriveDownloads } from "./memory-drive-downloads";
import { memoryLinkPreferences } from "./memory-link-preferences";
import { memorySkillListings } from "./memory-skill-listings";
import { memoryAgentListings, sourceOk } from "./memory-agent-listings";
import { memoryAgentMarket } from "./memory-agent-market";
import { memorySkillUsage } from "./memory-skill-usage";
import { memoryWidgetComments } from "./memory-widget-comments";
import { memoryWidgetShares } from "./memory-widget-shares";
import { memoryToolPermissions } from "./memory-tool-permissions";
import { memoryBrowser } from "./memory-browser";
import { memoryPermissionRules } from "./memory-permission-rules";
import { memoryToggles } from "./memory-toggles";
import { memoryByteSweep } from "./memory-byte-sweep";
import { memoryGithubInstallations } from "./memory-github";
import { memoryCaptures } from "./memory-captures";
import { memorySystemTurns } from "./memory-system-turns";
import { memoryTasks } from "./memory-tasks";
import { memoryTenantLog } from "./memory-tenant-log";
import { memoryTranscripts } from "./memory-transcripts";
import { memoryConnectorConnections } from "./memory-connector-connections";
import { memoryMarketplace } from "./memory-marketplace";
import { memoryChannels } from "./memory-channels";
import { memoryDeployments } from "./memory-deployments";
import { memoryDrive } from "./memory-drive";
import { memoryDriveShares } from "./memory-drive-shares";
import { memoryEnvironments, usableEnvironment } from "./memory-environments";
import { memoryIdentity } from "./memory-identity";
import { memoryInbox } from "./memory-inbox";
import { memoryMembership } from "./memory-membership";
import { memoryProjects } from "./memory-projects";
import { memoryProjectTriggers } from "./memory-project-triggers";
import { memoryWorkflowTriggers } from "./memory-workflow-triggers";
import { memoryWorkflowWaits } from "./memory-workflow-waits";
import { memoryWorkflows } from "./memory-workflows";
import { memoryMembers } from "./memory-members";
import type { AgentInstance, SessionRecord, Store } from "./store";
import type { TranscriptEntry } from "./store-transcripts";
import type { TenantEvent } from "./tenant-log";

/**
 * 메모리 DB. 계약 테스트의 기준이자 커널 테스트의 DB 다. 상태의 모양과 갈고리는 `./ledger` 에 있다.
 *
 * ⚠ 밖으로 내주는 값은 늘 새 객체다. 받은 쪽이 고쳐도 DB 가 바뀌지 않는다.
 * ⚠ 연산이 많아 표의 묶음마다 파일을 나눈다(`memory-projects.ts` · `memory-members.ts` · `memory-drive.ts` · `memory-drive-shares.ts` · `memory-deployments.ts` · `memory-channels.ts` · `memory-app-access.ts` · `memory-inbox.ts` · `memory-app-credentials.ts` · `memory-app-installations.ts` · `memory-link-preferences.ts` · `memory-environments.ts` · `memory-identity.ts` · `memory-membership.ts`). 이 파일은 그 묶음을 모아 포트 하나로 낸다.
 * ⚠ 고용한 에이전트가 새로 가리키는 환경은 그 테넌트의 보관하지 않은 환경이어야 하고, 아니면 고용은 `undefined` 를 돌려준다. 세션이 적는 환경은
 *    프로젝트 · 고용한 에이전트처럼 따로 재지 않는다. Postgres 에서는 외래 키 (environment_id, tenant_id) 가 막는다.
 */
const newestFirst = (left: SessionRecord, right: SessionRecord): number => right.updatedAt.localeCompare(left.updatedAt);

/** 기억의 키. 조직 공개는 경로 그대로라 12b 전의 줄이 같은 키로 읽힌다 */
const memoryKey = (scope: string, path: string): string => (scope === ORG_MEMORY ? path : `${scope}\u0000${path}`);

/** 범위가 없는 지난 줄을 조직 공개로 읽는다 */
const scoped = <T extends { readonly scope?: string }>(row: T): T & { readonly scope: string } => ({ ...row, scope: row.scope ?? ORG_MEMORY });

const inMemoryEvents = (): Omit<LedgerHooks, "save"> =>
{
    const events = new Map<string, Array<RecordingEntry>>();
    const transcripts = new Map<string, Map<string, Array<TranscriptEntry>>>();
    const logs = new Map<string, Array<TenantEvent>>();

    return {
        appendTenantLog: (tenantId, event) => logs.set(tenantId, [...(logs.get(tenantId) ?? []), structuredClone(event)]),
        readTenantLog: (tenantId) => structuredClone(logs.get(tenantId) ?? []),
        replaceTenantLog: (tenantId, kept) => logs.set(tenantId, structuredClone([...kept])),
        tenantLogs: () => [...logs.keys()],
        appendEvent: (sessionId, entry) => events.set(sessionId, [...(events.get(sessionId) ?? []), structuredClone(entry)]),
        readEvents: (sessionId) => structuredClone(events.get(sessionId) ?? []),
        removeEvents: (sessionId) =>
        {
            events.delete(sessionId);
            transcripts.delete(sessionId);
        },
        appendTranscript: (sessionId, key, entries) =>
        {
            const keys = transcripts.get(sessionId) ?? new Map<string, Array<TranscriptEntry>>();

            keys.set(key, [...(keys.get(key) ?? []), ...structuredClone(entries)]);
            transcripts.set(sessionId, keys);
        },
        readTranscript: (sessionId, key) =>
        {
            const found = transcripts.get(sessionId)?.get(key);

            return found === undefined ? undefined : structuredClone(found);
        },
        hasTranscript: (sessionId) => [...(transcripts.get(sessionId)?.values() ?? [])].some((entries) => entries.length > 0),
    };
};

export const memoryStore = (state: LedgerState = emptyLedger(), hooks: LedgerHooks = { save: () => undefined, ...inMemoryEvents() }): Store & UpkeepStore =>
{
    const save = (): void => hooks.save(state);

    const sessionOf = (tenantId: string, id: string): SessionRecord | undefined => ofTenant(state.sessions, tenantId, id);

    const store: Store = {
        kind: "memory",
        ensureTenant: async (tenant) =>
        {
            state.tenants[tenant.id] = { ...tenant };
            save();
        },

        createSession: async (session) =>
        {
            const refused = newSessionTaskIssue(state, session);

            if (refused !== undefined)
            {
                return Promise.reject(refused);
            }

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
                .filter((row) => filter.threadIds === undefined || (row.threadId !== undefined && filter.threadIds.includes(row.threadId)))
                .filter((row) => filter.taskIds === undefined || (row.taskId !== undefined && filter.taskIds.includes(row.taskId)))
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
            // Postgres 는 외래 키의 cascade 로 삭제한다. 같은 일을 한다
            state.sessionWakes = Object.fromEntries(Object.entries(state.sessionWakes).filter(([, wake]) => wake.sessionId !== id));
            state.widgetThreads = Object.fromEntries(Object.entries(state.widgetThreads).filter(([, stored]) => stored.thread.sessionId !== id));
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
        readEvents: async (sessionId, from = 0) => (state.sessions[sessionId] === undefined ? [] : hooks.readEvents(sessionId).slice(from)),

        ...memoryProjects(state, save),
        ...memorySessionWork(state, save),
        ...memoryProjectTriggers(state, save),
        ...memoryWorkflows(state, save),
        ...memoryWorkflowWaits(state, save),
        ...memoryWorkflowTriggers(state, save),
        ...memoryMembers(state, save),
        ...memoryDrive(state, save),
        ...memoryDriveShares(state, save),
        ...memoryDeployments(state, save),
        ...memoryAgentListings(state, save),
        ...memoryAgentMarket(state, save),
        ...memoryChannels(state, save),
        ...memoryAppAccess(state, save),
        ...memoryInbox(state, save),
        ...memoryAppCredentials(state, save),
        ...memoryAppInstallations(state, save),
        ...memoryLinkPreferences(state, save),
        ...memoryWidgetComments(state, save),
        ...memorySkillUsage(state, save),
        ...memorySkillListings(state, save),
        ...memoryWidgetShares(state, save),
        ...memoryToolPermissions(state, save),
        ...memoryBrowser(state, save),
        ...memoryPermissionRules(state, save),
        ...memoryToggles(state, save),
        ...memoryByteSweep(state, save),
        ...memoryGithubInstallations(state, save),
        ...memoryAgenda(state, save),
        ...memoryOrgSkills(state, save),
        ...memoryDriveDownloads(state, save),
        ...memoryCaptures(state, save),
        ...memoryTranscripts(state, hooks),
        ...memorySystemTurns(state, hooks.turnShelf),
        ...memoryTenantLog(state, hooks, save),
        ...memoryTasks(state, save),
        ...memoryMarketplace(state, save),
        ...memoryConnectorConnections(state, save),
        ...memoryEnvironments(state, save),
        ...memoryIdentity(state, save),
        ...memoryMembership(state, save),

        createAgent: async (tenantId, agent) =>
        {
            // ⚠ 운영이 관리하는 정의는 조직마다 하나다. Postgres 의 agent_managed_unique 와 짝이다
            const managed = managedKindOf(agent.config);
            const existing = managed === undefined ? undefined : Object.values(state.agents).find((row) => row.tenantId === tenantId && !row.archived && managedKindOf(row.config) === managed);

            if (existing !== undefined)
            {
                return structuredClone(existing);
            }

            const record: Agent = { id: agent.id, tenantId, version: 1, config: structuredClone(agent.config), createdAt: agent.now, updatedAt: agent.now, archived: false, ...(agent.createdBy === undefined ? {} : { createdBy: agent.createdBy }) };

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
        archiveAgent: async (tenantId, id, now) =>
        {
            const found = ofTenant(state.agents, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            if (!found.archived)
            {
                state.agents[id] = { ...found, archived: true, updatedAt: now };
                save();
            }

            return structuredClone(state.agents[id]);
        },
        getAgent: async (tenantId, id) =>
        {
            const found = ofTenant(state.agents, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        getAgentVersion: async (tenantId, id, version) =>
            ofTenant(state.agents, tenantId, id) === undefined ? undefined : structuredClone(state.versions[id]?.find((row) => row.version === version)),
        listAgents: async (tenantId, createdBy) =>
            Object.values(state.agents).filter((row) => row.tenantId === tenantId && (createdBy === undefined || row.createdBy === createdBy)).map((row) => structuredClone(row)),
        listAgentVersions: async (tenantId, id) => (ofTenant(state.agents, tenantId, id) === undefined ? [] : structuredClone(state.versions[id] ?? [])),

        hire: async (tenantId, instance) =>
        {
            const environmentOk = instance.environmentId === undefined || usableEnvironment(state, tenantId, instance.environmentId);

            if (!sourceOk(state, tenantId, instance) || ofTenant(state.memoryStores, tenantId, instance.memoryStoreId) === undefined || !environmentOk)
            {
                return undefined;
            }

            // ⚠ 운영이 관리하는 정의의 내부 줄은 조직마다 하나다. Postgres 의 agent_instance_managed_unique 와 짝이다
            const managedOf = (agentId: string | undefined): string | undefined =>
            {
                const agent = agentId === undefined ? undefined : ofTenant(state.agents, tenantId, agentId);

                return agent === undefined ? undefined : managedKindOf(agent.config);
            };
            const managed = managedOf(instance.agentId);
            const live = managed === undefined ? undefined : Object.values(state.agentInstances).find((row) => row.tenantId === tenantId && row.status !== "archived" && managedOf(row.agentId) === managed);

            if (live !== undefined)
            {
                return { ...live };
            }

            const record: AgentInstance = { ...instance, tenantId, status: "active" };

            state.agentInstances[record.id] = record;
            save();

            return { ...record };
        },
        getAgentInstance: async (tenantId, id) =>
        {
            const found = ofTenant(state.agentInstances, tenantId, id);

            return found === undefined ? undefined : { ...found };
        },
        listAgentInstances: async (tenantId, agentId, hiredBy) =>
            Object.values(state.agentInstances)
                .filter((row) => row.tenantId === tenantId && (agentId === undefined || row.agentId === agentId) && (hiredBy === undefined || row.hiredBy === hiredBy))
                .map((row) => ({ ...row })),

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
        listMemories: async (tenantId, storeId, scope) =>
            ofTenant(state.memoryStores, tenantId, storeId) === undefined
                ? []
                : Object.values(state.memories[storeId] ?? {})
                    .map(scoped)
                    .filter((row) => scope === undefined || row.scope === scope)
                    .sort((left, right) => left.scope.localeCompare(right.scope) || left.path.localeCompare(right.path)),
        writeMemory: async (tenantId, storeId, change) =>
        {
            const files = state.memories[storeId];

            if (ofTenant(state.memoryStores, tenantId, storeId) === undefined || files === undefined)
            {
                return undefined;
            }

            const scope = change.scope ?? ORG_MEMORY;
            const key = memoryKey(scope, change.path);
            const before = files[key];

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return undefined;
            }

            const version: MemoryVersion = {
                id: change.id,
                storeId,
                scope,
                path: change.path,
                operation: change.content === null ? "deleted" : before === undefined ? "created" : "modified",
                content: change.content,
                actor: change.actor,
                createdAt: change.now,
            };

            if (change.content === null)
            {
                delete files[key];
            }
            else
            {
                files[key] = { storeId, scope, path: change.path, content: change.content, updatedAt: change.now };
            }

            state.memoryLog[storeId] = [...(state.memoryLog[storeId] ?? []), version];
            save();

            return { ...version };
        },
        memoryVersions: async (tenantId, storeId, path, scope) =>
            ofTenant(state.memoryStores, tenantId, storeId) === undefined
                ? []
                : (state.memoryLog[storeId] ?? []).map(scoped).filter((version) => (path === undefined || version.path === path) && (scope === undefined || version.scope === scope)),
    };

    // ⚠ 서버가 뜰 때의 맞추기 재료는 다른 읽기를 이어 모은다(`upkeep.ts`). 같은 사실을 Postgres 는 질의 하나로 읽는다
    return { ...store, listTenantUpkeep: () => tenantUpkeepOf(store) };
};
