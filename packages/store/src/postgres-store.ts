import pg from "pg";

import { managedKindOf, ORG_MEMORY, storedConfig, updateOutcome, type Agent, type AgentConfig, type AgentVersion, type Memory, type MemoryActor, type MemoryStore, type MemoryVersion, type SessionRecord, type Store, type UpkeepStore } from "@os-playground/agents";
import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

import { postgresAppAccess } from "./postgres-app-access";
import { postgresAppCredentials } from "./postgres-app-credentials";
import { postgresAppInstallations } from "./postgres-app-installations";
import { postgresAgenda } from "./postgres-agenda";
import { postgresCaptures } from "./postgres-captures";
import { postgresProxyTurns } from "./postgres-proxy-turns";
import { postgresSystemTurns } from "./postgres-system-turns";
import { postgresTasks } from "./postgres-tasks";
import { postgresTenantLog } from "./postgres-tenant-log";
import { postgresTranscripts } from "./postgres-transcripts";
import { postgresDriveDownloads } from "./postgres-drive-downloads";
import { postgresLinkPreferences } from "./postgres-link-preferences";
import { postgresSkillListings } from "./postgres-skill-listings";
import { postgresAgentListings } from "./postgres-agent-listings";
import { postgresAgentMarket } from "./postgres-agent-market";
import { postgresSkillUsage } from "./postgres-skill-usage";
import { postgresWidgetComments } from "./postgres-widget-comments";
import { postgresWidgetShares } from "./postgres-widget-shares";
import { postgresToolPermissions } from "./postgres-tool-permissions";
import { postgresBrowser } from "./postgres-browser";
import { postgresPermissionRules } from "./postgres-permission-rules";
import { postgresToggles } from "./postgres-toggles";
import { postgresByteSweep } from "./postgres-byte-sweep";
import { postgresConnectorConnections } from "./postgres-connector-connections";
import { postgresGithubInstallations } from "./postgres-github";
import { postgresMarketplace } from "./postgres-marketplace";
import { postgresOrgSkills } from "./postgres-org-skills";
import { postgresChannels } from "./postgres-channels";
import { database, iso } from "./postgres-db";
import { postgresDrive } from "./postgres-drive";
import { postgresDriveShares } from "./postgres-drive-shares";
import { postgresEnvironments } from "./postgres-environments";
import { postgresIdentity } from "./postgres-identity";
import { postgresUpkeep } from "./postgres-upkeep";
import { postgresMembership } from "./postgres-membership";
import { postgresInstances } from "./postgres-instances";
import { postgresProjects } from "./postgres-projects";
import { postgresProjectTriggers } from "./postgres-project-triggers";
import { postgresWorkflowAppEvents } from "./postgres-workflow-app-events";
import { postgresWorkflowTriggers } from "./postgres-workflow-triggers";
import { postgresWorkflowWaits } from "./postgres-workflow-waits";
import { postgresWorkflows } from "./postgres-workflows";
import { postgresMembers } from "./postgres-members";

/**
 * Postgres DB(Supabase). 표는 `supabase/migrations/` 의 `os` 스키마다.
 *
 * ⚠ 커널은 RLS 를 지나지 않는 역할로 붙는다(Supabase 의 service_role, 로컬에서는 소유자). RLS 는 모두 거절이라 표를 읽는 것은
 *    이 서버뿐이고, **누가 무엇을 보는지는 여기서 정한다. 그래서 모든 질의가 tenant_id 로 좁힌다.**
 * ⚠ 여러 표를 함께 바꾸는 연산(에이전트 정의 고침 · 메모리 쓰기)은 한 트랜잭션이고, 지금 행을 `for update` 로 잡는다(`postgres-db.ts`).
 * ⚠ 연산이 많아 표의 묶음마다 파일을 나눈다(`postgres-projects.ts` · `postgres-members.ts` · `postgres-drive.ts` · `postgres-instances.ts` · `postgres-app-access.ts` · `postgres-app-credentials.ts` · `postgres-app-installations.ts` · `postgres-link-preferences.ts` · `postgres-org-skills.ts` · `postgres-channels.ts` · `postgres-environments.ts` · `postgres-identity.ts`). 이 파일은 그 묶음을 모아 포트 하나로 낸다.
 */
interface SessionRow
{
    id: string;
    tenant_id: string;
    header: RecordingHeader;
    title: string | null;
    archived: boolean;
    pinned: boolean;
    project_id: string | null;
    agent_instance_id: string | null;
    agent_id: string | null;
    agent_version: number | null;
    thread_id: string | null;
    environment_id: string | null;
    opened_by: string | null;
    created_at: Date;
    updated_at: Date;
}

interface AgentRow
{
    id: string;
    tenant_id: string;
    version: number;
    archived: boolean;
    created_at: Date;
    updated_at: Date;
    config: AgentConfig;
    created_by: string | null;
}

interface VersionRow
{
    agent_id: string;
    version: number;
    config: AgentConfig;
    created_at: Date;
}

interface MemoryStoreRow
{
    id: string;
    tenant_id: string;
    name: string;
    description: string | null;
    created_at: Date;
}

interface MemoryRow
{
    store_id: string;
    scope: string;
    path: string;
    content: string;
    updated_at: Date;
}

interface MemoryVersionRow
{
    id: string;
    store_id: string;
    scope: string;
    path: string;
    operation: MemoryVersion["operation"];
    content: string | null;
    actor: MemoryActor;
    created_at: Date;
}

const toSession = (row: SessionRow): SessionRecord => ({
    id: row.id,
    tenantId: row.tenant_id,
    header: row.header,
    archived: row.archived,
    pinned: row.pinned,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.title === null ? {} : { title: row.title }),
    ...(row.project_id === null ? {} : { projectId: row.project_id }),
    ...(row.agent_instance_id === null ? {} : { instanceId: row.agent_instance_id }),
    ...(row.agent_id === null ? {} : { agentId: row.agent_id }),
    ...(row.agent_version === null ? {} : { agentVersion: row.agent_version }),
    ...(row.thread_id === null ? {} : { threadId: row.thread_id }),
    ...(row.environment_id === null ? {} : { environmentId: row.environment_id }),
    ...(row.opened_by === null ? {} : { openedBy: row.opened_by }),
});

// ⚠ 2026-11-18 전의 에이전트 정의에 남은 MCP 서버 · 커스텀 도구 · 스킬 · 도구 권한 칸은 읽을 때 버린다(`storedConfig`)
const toAgent = (row: AgentRow): Agent => ({
    id: row.id,
    tenantId: row.tenant_id,
    version: row.version,
    config: storedConfig(row.config),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    archived: row.archived,
    ...(row.created_by === null ? {} : { createdBy: row.created_by }),
});

const toVersion = (row: VersionRow): AgentVersion => ({ agentId: row.agent_id, version: row.version, config: storedConfig(row.config), createdAt: iso(row.created_at) });

const toMemoryStore = (row: MemoryStoreRow): MemoryStore => ({ id: row.id, tenantId: row.tenant_id, name: row.name, createdAt: iso(row.created_at), ...(row.description === null ? {} : { description: row.description }) });

const toMemory = (row: MemoryRow): Memory => ({ storeId: row.store_id, scope: row.scope, path: row.path, content: row.content, updatedAt: iso(row.updated_at) });

const toMemoryVersion = (row: MemoryVersionRow): MemoryVersion => ({ id: row.id, storeId: row.store_id, scope: row.scope, path: row.path, operation: row.operation, content: row.content, actor: row.actor, createdAt: iso(row.created_at) });

const AGENT_COLUMNS = "a.id, a.tenant_id, a.version, a.archived, a.created_at, a.updated_at, a.created_by, v.config";

export interface PostgresStore extends Store, UpkeepStore
{
    readonly close: () => Promise<void>;
}

export const postgresStore = (connectionString: string): PostgresStore =>
{
    const pool = new pg.Pool({ connectionString, max: 5 });

    const db = database(pool);
    const { rows, transaction } = db;

    const agentOf = async (tenantId: string, id: string): Promise<Agent | undefined> =>
    {
        const [row] = await rows<AgentRow>(`select ${AGENT_COLUMNS} from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version where a.tenant_id = $1 and a.id = $2`, [tenantId, id]);

        return row === undefined ? undefined : toAgent(row);
    };

    return {
        kind: "postgres",
        close: () => pool.end(),
        ensureTenant: async (tenant) =>
        {
            // ⚠ 「전체」 팀은 세우지 않는다(2026-11-20, 팀을 걷었다). 사람의 기본 프로젝트는 커널이 세운다
            await rows("insert into os.tenant (id, name) values ($1, $2) on conflict (id) do update set name = excluded.name", [tenant.id, tenant.name]);
        },

        createSession: async (session) =>
        {
            const [row] = await rows<SessionRow>(
                `insert into os.session (id, tenant_id, header, title, pinned, project_id, agent_instance_id, agent_id, agent_version, thread_id, environment_id, opened_by, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $11, $12, $13, $10, $10) returning *`,
                [
                    session.id,
                    session.tenantId,
                    JSON.stringify(session.header),
                    session.title ?? null,
                    session.pinned ?? false,
                    session.projectId ?? null,
                    session.instanceId ?? null,
                    session.agentId ?? null,
                    session.agentVersion ?? null,
                    session.createdAt,
                    session.threadId ?? null,
                    session.environmentId ?? null,
                    session.openedBy ?? null,
                ],
            );

            if (row === undefined)
            {
                throw new Error("세션을 열지 못했어요");
            }

            return toSession(row);
        },
        getSession: async (tenantId, id) =>
        {
            const [row] = await rows<SessionRow>("select * from os.session where tenant_id = $1 and id = $2", [tenantId, id]);

            return row === undefined ? undefined : toSession(row);
        },
        listSessions: async (tenantId, filter = {}) =>
            (await rows<SessionRow>(
                `select * from os.session where tenant_id = $1 and archived = $2
                   and ($3::uuid is null or project_id = $3) and ($4::uuid is null or agent_instance_id = $4)
                   and ($5::uuid[] is null or thread_id = any($5))
                 order by updated_at desc`,
                [tenantId, filter.archived ?? false, filter.projectId ?? null, filter.instanceId ?? null, filter.threadIds === undefined ? null : [...filter.threadIds]],
            )).map(toSession),
        updateSession: async (tenantId, id, patch, now) =>
        {
            const [row] = await rows<SessionRow>(
                `update os.session set title = coalesce($3, title), archived = coalesce($4, archived), pinned = coalesce($5, pinned), updated_at = $6
                 where tenant_id = $1 and id = $2 returning *`,
                [tenantId, id, patch.title ?? null, patch.archived ?? null, patch.pinned ?? null, now],
            );

            return row === undefined ? undefined : toSession(row);
        },
        deleteSession: async (tenantId, id) => (await rows<{ id: string }>("delete from os.session where tenant_id = $1 and id = $2 returning id", [tenantId, id])).length > 0,
        appendEvent: async (sessionId, entry, now) =>
        {
            await rows(
                `with target as (update os.session set updated_at = $3 where id = $1 returning id, tenant_id)
                 insert into os.session_event (session_id, tenant_id, entry) select id, tenant_id, $2 from target`,
                [sessionId, JSON.stringify(entry), now],
            );
        },
        readEvents: async (sessionId, from = 0) => (await rows<{ entry: RecordingEntry }>("select entry from os.session_event where session_id = $1 order by seq offset $2", [sessionId, from])).map((row) => row.entry),

        ...postgresProjects(db),
        ...postgresProjectTriggers(db),
        ...postgresWorkflows(db),
        ...postgresWorkflowWaits(db),
        ...postgresWorkflowTriggers(db),
        ...postgresWorkflowAppEvents(db),
        ...postgresMembers(db),
        ...postgresDrive(db),
        ...postgresDriveShares(db),
        ...postgresChannels(db),

        createAgent: async (tenantId, agent) => transaction(async (client) =>
        {
            // ⚠ 운영이 관리하는 정의는 조직마다 하나다(agent_managed_unique, 20261124000000). 함께 세우면 진 쪽은 넣지 않고 이긴 쪽의 줄을 읽는다
            const managed = managedKindOf(agent.config) ?? null;
            const inserted = await client.query(
                `insert into os.agent (id, tenant_id, version, created_at, updated_at, created_by, managed) values ($1, $2, 1, $3, $3, $4, $5)
                 on conflict (tenant_id, managed) where managed is not null and not archived do nothing`,
                [agent.id, tenantId, agent.now, agent.createdBy ?? null, managed],
            );

            if (inserted.rowCount === 0)
            {
                const existing = (await client.query<AgentRow>(
                    `select ${AGENT_COLUMNS} from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version where a.tenant_id = $1 and a.managed = $2 and not a.archived`,
                    [tenantId, managed],
                )).rows[0];

                if (existing === undefined)
                {
                    throw new Error(`운영이 관리하는 정의를 세우지도 읽지도 못했어요(${tenantId})`);
                }

                return toAgent(existing);
            }

            await client.query("insert into os.agent_version (agent_id, tenant_id, version, config, created_at) values ($1, $2, 1, $3, $4)", [agent.id, tenantId, JSON.stringify(agent.config), agent.now]);

            return { id: agent.id, tenantId, version: 1, config: agent.config, createdAt: agent.now, updatedAt: agent.now, archived: false, ...(agent.createdBy === undefined ? {} : { createdBy: agent.createdBy }) };
        }),
        updateAgent: async (tenantId, id, config, now, expectedVersion) => transaction(async (client) =>
        {
            const current = (await client.query<AgentRow>(
                `select ${AGENT_COLUMNS} from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version where a.tenant_id = $1 and a.id = $2 for update of a`,
                [tenantId, id],
            )).rows[0];

            if (current === undefined)
            {
                return undefined;
            }

            const outcome = updateOutcome({ agentId: id, version: current.version, config: current.config, createdAt: iso(current.created_at) }, config, expectedVersion);

            if (outcome.kind === "conflict")
            {
                return "conflict" as const;
            }

            if (outcome.kind === "unchanged")
            {
                return toAgent(current);
            }

            await client.query("insert into os.agent_version (agent_id, tenant_id, version, config, created_at) values ($1, $2, $3, $4, $5)", [id, tenantId, outcome.version, JSON.stringify(config), now]);
            await client.query("update os.agent set version = $3, updated_at = $4 where tenant_id = $1 and id = $2", [tenantId, id, outcome.version, now]);

            return { ...toAgent(current), version: outcome.version, config, updatedAt: now };
        }),
        archiveAgent: async (tenantId, id, now) =>
        {
            // ⚠ 이미 보관한 에이전트 정의는 시각을 다시 쓰지 않는다
            await rows("update os.agent set archived = true, updated_at = $3 where tenant_id = $1 and id = $2 and not archived", [tenantId, id, now]);

            return agentOf(tenantId, id);
        },
        getAgent: agentOf,
        getAgentVersion: async (tenantId, id, version) =>
        {
            const [row] = await rows<VersionRow>("select agent_id, version, config, created_at from os.agent_version where tenant_id = $1 and agent_id = $2 and version = $3", [tenantId, id, version]);

            return row === undefined ? undefined : toVersion(row);
        },
        listAgents: async (tenantId, createdBy) =>
            (await rows<AgentRow>(
                `select ${AGENT_COLUMNS} from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version
                 where a.tenant_id = $1 and ($2::text is null or a.created_by = $2) order by a.created_at`,
                [tenantId, createdBy ?? null],
            )).map(toAgent),
        listAgentVersions: async (tenantId, id) =>
            (await rows<VersionRow>("select agent_id, version, config, created_at from os.agent_version where tenant_id = $1 and agent_id = $2 order by version", [tenantId, id])).map(toVersion),

        ...postgresInstances(db),
        ...postgresAgentListings(db),
        ...postgresAgentMarket(db),
        ...postgresAppAccess(db),
        ...postgresAppCredentials(db),
        ...postgresAppInstallations(db),
        ...postgresLinkPreferences(db),
        ...postgresWidgetComments(db),
        ...postgresSkillUsage(db),
        ...postgresSkillListings(db),
        ...postgresWidgetShares(db),
        ...postgresToolPermissions(db),
        ...postgresBrowser(db),
        ...postgresPermissionRules(db),
        ...postgresToggles(db),
        ...postgresByteSweep(db),
        ...postgresGithubInstallations(db),
        ...postgresAgenda(db),
        ...postgresOrgSkills(db),
        ...postgresDriveDownloads(db),
        ...postgresCaptures(db),
        ...postgresTranscripts(db),
        ...postgresSystemTurns(db),
        ...postgresProxyTurns(db),
        ...postgresTenantLog(db),
        ...postgresTasks(db),
        ...postgresMarketplace(db),
        ...postgresConnectorConnections(db),
        ...postgresEnvironments(db),
        ...postgresIdentity(db),
        ...postgresUpkeep(db),
        ...postgresMembership(db),

        createMemoryStore: async (tenantId, memory) =>
        {
            const [row] = await rows<MemoryStoreRow>("insert into os.memory_store (id, tenant_id, name, description, created_at) values ($1, $2, $3, $4, $5) returning *", [memory.id, tenantId, memory.name, memory.description ?? null, memory.createdAt]);

            if (row === undefined)
            {
                throw new Error("메모리 저장소를 만들지 못했어요");
            }

            return toMemoryStore(row);
        },
        getMemoryStore: async (tenantId, id) =>
        {
            const [row] = await rows<MemoryStoreRow>("select * from os.memory_store where tenant_id = $1 and id = $2", [tenantId, id]);

            return row === undefined ? undefined : toMemoryStore(row);
        },
        listMemories: async (tenantId, storeId, scope) =>
            (await rows<MemoryRow>(
                "select store_id, scope, path, content, updated_at from os.memory where tenant_id = $1 and store_id = $2 and ($3::text is null or scope = $3) order by scope, path",
                [tenantId, storeId, scope ?? null],
            )).map(toMemory),
        writeMemory: async (tenantId, storeId, change) => transaction(async (client) =>
        {
            const owned = (await client.query<{ id: string }>("select id from os.memory_store where tenant_id = $1 and id = $2 for update", [tenantId, storeId])).rows[0];

            if (owned === undefined)
            {
                return undefined;
            }

            const scope = change.scope ?? ORG_MEMORY;
            const before = (await client.query<{ content: string }>("select content from os.memory where store_id = $1 and scope = $2 and path = $3", [storeId, scope, change.path])).rows[0];

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return undefined;
            }

            if (change.content === null)
            {
                await client.query("delete from os.memory where store_id = $1 and scope = $2 and path = $3", [storeId, scope, change.path]);
            }
            else
            {
                await client.query(
                    `insert into os.memory (store_id, tenant_id, scope, path, content, updated_at) values ($1, $2, $3, $4, $5, $6)
                     on conflict (store_id, scope, path) do update set content = excluded.content, updated_at = excluded.updated_at`,
                    [storeId, tenantId, scope, change.path, change.content, change.now],
                );
            }

            const operation: MemoryVersion["operation"] = change.content === null ? "deleted" : before === undefined ? "created" : "modified";
            const row = (await client.query<MemoryVersionRow>(
                "insert into os.memory_version (id, store_id, tenant_id, scope, path, operation, content, actor, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *",
                [change.id, storeId, tenantId, scope, change.path, operation, change.content, JSON.stringify(change.actor), change.now],
            )).rows[0];

            return row === undefined ? undefined : toMemoryVersion(row);
        }),
        memoryVersions: async (tenantId, storeId, path, scope) =>
            (await rows<MemoryVersionRow>(
                "select * from os.memory_version where tenant_id = $1 and store_id = $2 and ($3::text is null or path = $3) and ($4::text is null or scope = $4) order by seq",
                [tenantId, storeId, path ?? null, scope ?? null],
            )).map(toMemoryVersion),
    };
};
