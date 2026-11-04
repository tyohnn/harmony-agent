import pg from "pg";

import { updateOutcome, type Agent, type AgentConfig, type AgentVersion, type Instance, type Memory, type MemoryActor, type MemoryStore, type MemoryVersion, type Project, type SessionRecord, type Store } from "@os-playground/agents";
import type { RecordingEntry, RecordingHeader } from "@os-playground/session";

/**
 * Postgres 장부(Supabase). 표는 `supabase/migrations/` 의 `os` 스키마다.
 *
 * ⚠ 커널은 RLS 를 지나지 않는 역할로 붙는다(Supabase 의 service_role, 로컬에서는 소유자). RLS 는 모두 거절이라 표를 읽는 것은
 *    이 서버뿐이고, **누가 무엇을 보는지는 여기서 정한다. 그래서 모든 질의가 tenant_id 로 좁힌다.**
 * ⚠ 여러 표를 함께 바꾸는 연산(정의 고침 · 메모리 쓰기)은 한 트랜잭션이고, 지금 행을 `for update` 로 잡는다.
 * ⚠ 시각은 ISO 문자열로 받아 timestamptz 로 쓰고, 읽을 때 다시 ISO 문자열로 돌린다.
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
    instance_id: string | null;
    agent_id: string | null;
    agent_version: number | null;
    created_at: Date;
    updated_at: Date;
}

interface ProjectRow
{
    id: string;
    tenant_id: string;
    name: string;
    pinned: boolean;
    created_at: Date;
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
}

interface VersionRow
{
    agent_id: string;
    version: number;
    config: AgentConfig;
    created_at: Date;
}

interface InstanceRow
{
    id: string;
    tenant_id: string;
    agent_id: string;
    agent_version: number | null;
    initial_message: string | null;
    budget_usd: string | null;
    schedule: Instance["schedule"] | null;
    name: string;
    home: string;
    memory_store_id: string;
    hired_at: Date;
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
    path: string;
    content: string;
    updated_at: Date;
}

interface MemoryVersionRow
{
    id: string;
    store_id: string;
    path: string;
    operation: MemoryVersion["operation"];
    content: string | null;
    actor: MemoryActor;
    created_at: Date;
}

const iso = (date: Date): string => date.toISOString();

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
    ...(row.instance_id === null ? {} : { instanceId: row.instance_id }),
    ...(row.agent_id === null ? {} : { agentId: row.agent_id }),
    ...(row.agent_version === null ? {} : { agentVersion: row.agent_version }),
});

const toAgent = (row: AgentRow): Agent => ({ id: row.id, tenantId: row.tenant_id, version: row.version, config: row.config, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), archived: row.archived });

const toVersion = (row: VersionRow): AgentVersion => ({ agentId: row.agent_id, version: row.version, config: row.config, createdAt: iso(row.created_at) });

const toInstance = (row: InstanceRow): Instance => ({
    id: row.id,
    tenantId: row.tenant_id,
    agentId: row.agent_id,
    name: row.name,
    home: row.home,
    memoryStoreId: row.memory_store_id,
    hiredAt: iso(row.hired_at),
    ...(row.agent_version === null ? {} : { agentVersion: row.agent_version }),
    ...(row.initial_message === null ? {} : { initialMessage: row.initial_message }),
    // ⚠ numeric 은 글로 온다. 돈은 소수 넷째 자리까지 둔다
    ...(row.budget_usd === null ? {} : { budgetUsd: Number(row.budget_usd) }),
    ...(row.schedule === null ? {} : { schedule: row.schedule }),
});

const toMemoryStore = (row: MemoryStoreRow): MemoryStore => ({ id: row.id, tenantId: row.tenant_id, name: row.name, createdAt: iso(row.created_at), ...(row.description === null ? {} : { description: row.description }) });

const toMemory = (row: MemoryRow): Memory => ({ storeId: row.store_id, path: row.path, content: row.content, updatedAt: iso(row.updated_at) });

const toMemoryVersion = (row: MemoryVersionRow): MemoryVersion => ({ id: row.id, storeId: row.store_id, path: row.path, operation: row.operation, content: row.content, actor: row.actor, createdAt: iso(row.created_at) });

const AGENT_COLUMNS = "a.id, a.tenant_id, a.version, a.archived, a.created_at, a.updated_at, v.config";

export interface PostgresStore extends Store
{
    readonly close: () => Promise<void>;
}

export const postgresStore = (connectionString: string): PostgresStore =>
{
    const pool = new pg.Pool({ connectionString, max: 5 });

    const rows = async <R extends pg.QueryResultRow>(text: string, values: ReadonlyArray<unknown> = []): Promise<Array<R>> =>
        (await pool.query<R>(text, [...values])).rows;

    const transaction = async <T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> =>
    {
        const client = await pool.connect();

        try
        {
            await client.query("begin");

            const result = await work(client);

            await client.query("commit");

            return result;
        }
        catch (error)
        {
            await client.query("rollback");
            throw error;
        }
        finally
        {
            client.release();
        }
    };

    const projectOf = async (tenantId: string, id: string): Promise<Project | undefined> =>
    {
        const [row] = await rows<ProjectRow>("select id, tenant_id, name, pinned, created_at from os.project where tenant_id = $1 and id = $2", [tenantId, id]);

        if (row === undefined)
        {
            return undefined;
        }

        const messages = await rows<{ text: string; thread_id: string; at: Date }>("select text, thread_id, at from os.project_message where project_id = $1 order by seq", [id]);

        return { id: row.id, tenantId: row.tenant_id, name: row.name, pinned: row.pinned, createdAt: iso(row.created_at), messages: messages.map((message) => ({ text: message.text, threadId: message.thread_id, at: iso(message.at) })) };
    };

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
            await rows("insert into os.tenant (id, name) values ($1, $2) on conflict (id) do update set name = excluded.name", [tenant.id, tenant.name]);
        },

        createSession: async (session) =>
        {
            const [row] = await rows<SessionRow>(
                `insert into os.session (id, tenant_id, header, title, pinned, project_id, instance_id, agent_id, agent_version, created_at, updated_at)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) returning *`,
                [session.id, session.tenantId, JSON.stringify(session.header), session.title ?? null, session.pinned ?? false, session.projectId ?? null, session.instanceId ?? null, session.agentId ?? null, session.agentVersion ?? null, session.createdAt],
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
                   and ($3::uuid is null or project_id = $3) and ($4::uuid is null or instance_id = $4)
                 order by updated_at desc`,
                [tenantId, filter.archived ?? false, filter.projectId ?? null, filter.instanceId ?? null],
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
        readEvents: async (sessionId) => (await rows<{ entry: RecordingEntry }>("select entry from os.session_event where session_id = $1 order by seq", [sessionId])).map((row) => row.entry),

        createProject: async (tenantId, project) =>
        {
            await rows("insert into os.project (id, tenant_id, name, pinned, created_at) values ($1, $2, $3, $4, $5)", [project.id, tenantId, project.name, project.pinned, project.createdAt]);

            return { ...project, tenantId, messages: [] };
        },
        getProject: projectOf,
        listProjects: async (tenantId) =>
        {
            const ids = await rows<{ id: string }>("select id from os.project where tenant_id = $1 order by created_at desc", [tenantId]);
            const found = await Promise.all(ids.map((row) => projectOf(tenantId, row.id)));

            return found.flatMap((project) => (project === undefined ? [] : [project]));
        },
        updateProject: async (tenantId, id, patch) =>
        {
            const changed = await rows<{ id: string }>("update os.project set name = coalesce($3, name), pinned = coalesce($4, pinned) where tenant_id = $1 and id = $2 returning id", [tenantId, id, patch.name ?? null, patch.pinned ?? null]);

            return changed.length === 0 ? undefined : projectOf(tenantId, id);
        },
        addProjectMessage: async (tenantId, projectId, message) =>
        {
            const added = await rows<{ project_id: string }>(
                "insert into os.project_message (project_id, tenant_id, text, thread_id, at) select id, tenant_id, $3, $4, $5 from os.project where tenant_id = $1 and id = $2 returning project_id",
                [tenantId, projectId, message.text, message.threadId, message.at],
            );

            return added.length === 0 ? undefined : projectOf(tenantId, projectId);
        },

        createAgent: async (tenantId, agent) => transaction(async (client) =>
        {
            await client.query("insert into os.agent (id, tenant_id, version, created_at, updated_at) values ($1, $2, 1, $3, $3)", [agent.id, tenantId, agent.now]);
            await client.query("insert into os.agent_version (agent_id, tenant_id, version, config, created_at) values ($1, $2, 1, $3, $4)", [agent.id, tenantId, JSON.stringify(agent.config), agent.now]);

            return { id: agent.id, tenantId, version: 1, config: agent.config, createdAt: agent.now, updatedAt: agent.now, archived: false };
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
        getAgent: agentOf,
        getAgentVersion: async (tenantId, id, version) =>
        {
            const [row] = await rows<VersionRow>("select agent_id, version, config, created_at from os.agent_version where tenant_id = $1 and agent_id = $2 and version = $3", [tenantId, id, version]);

            return row === undefined ? undefined : toVersion(row);
        },
        listAgents: async (tenantId) =>
            (await rows<AgentRow>(`select ${AGENT_COLUMNS} from os.agent a join os.agent_version v on v.agent_id = a.id and v.version = a.version where a.tenant_id = $1 order by a.created_at`, [tenantId])).map(toAgent),
        listAgentVersions: async (tenantId, id) =>
            (await rows<VersionRow>("select agent_id, version, config, created_at from os.agent_version where tenant_id = $1 and agent_id = $2 order by version", [tenantId, id])).map(toVersion),

        hire: async (tenantId, instance) =>
        {
            const [row] = await rows<InstanceRow>(
                `insert into os.instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, agent_version, initial_message, budget_usd, schedule)
                 select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
                 where exists (select 1 from os.agent where tenant_id = $2 and id = $3) and exists (select 1 from os.memory_store where tenant_id = $2 and id = $6)
                 returning *`,
                [instance.id, tenantId, instance.agentId, instance.name, instance.home, instance.memoryStoreId, instance.hiredAt, instance.agentVersion ?? null, instance.initialMessage ?? null, instance.budgetUsd ?? null, instance.schedule === undefined ? null : JSON.stringify(instance.schedule)],
            );

            return row === undefined ? undefined : toInstance(row);
        },
        getInstance: async (tenantId, id) =>
        {
            const [row] = await rows<InstanceRow>("select * from os.instance where tenant_id = $1 and id = $2", [tenantId, id]);

            return row === undefined ? undefined : toInstance(row);
        },
        listInstances: async (tenantId, agentId) =>
            (await rows<InstanceRow>("select * from os.instance where tenant_id = $1 and ($2::uuid is null or agent_id = $2) order by hired_at", [tenantId, agentId ?? null])).map(toInstance),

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
        listMemories: async (tenantId, storeId) =>
            (await rows<MemoryRow>("select store_id, path, content, updated_at from os.memory where tenant_id = $1 and store_id = $2 order by path", [tenantId, storeId])).map(toMemory),
        writeMemory: async (tenantId, storeId, change) => transaction(async (client) =>
        {
            const owned = (await client.query<{ id: string }>("select id from os.memory_store where tenant_id = $1 and id = $2 for update", [tenantId, storeId])).rows[0];

            if (owned === undefined)
            {
                return undefined;
            }

            const before = (await client.query<{ content: string }>("select content from os.memory where store_id = $1 and path = $2", [storeId, change.path])).rows[0];

            if ((before === undefined && change.content === null) || before?.content === change.content)
            {
                return undefined;
            }

            if (change.content === null)
            {
                await client.query("delete from os.memory where store_id = $1 and path = $2", [storeId, change.path]);
            }
            else
            {
                await client.query(
                    `insert into os.memory (store_id, tenant_id, path, content, updated_at) values ($1, $2, $3, $4, $5)
                     on conflict (store_id, path) do update set content = excluded.content, updated_at = excluded.updated_at`,
                    [storeId, tenantId, change.path, change.content, change.now],
                );
            }

            const operation: MemoryVersion["operation"] = change.content === null ? "deleted" : before === undefined ? "created" : "modified";
            const row = (await client.query<MemoryVersionRow>(
                "insert into os.memory_version (id, store_id, tenant_id, path, operation, content, actor, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8) returning *",
                [change.id, storeId, tenantId, change.path, operation, change.content, JSON.stringify(change.actor), change.now],
            )).rows[0];

            return row === undefined ? undefined : toMemoryVersion(row);
        }),
        memoryVersions: async (tenantId, storeId, path) =>
            (await rows<MemoryVersionRow>("select * from os.memory_version where tenant_id = $1 and store_id = $2 and ($3::text is null or path = $3) order by seq", [tenantId, storeId, path ?? null])).map(toMemoryVersion),
    };
};
