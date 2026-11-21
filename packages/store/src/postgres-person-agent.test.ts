import { readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { blankConfig, harmonyConfig, type AgentConfig, type Store } from "@os-playground/agents";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 마이그레이션 `20261121000000_person_agent.sql` 의 걷는 몸(「걷기 시작」 ~ 「걷기 끝」)을 지금 DB 에 다시 실행해 잰다(2026-11-20).
 * 로컬 DB 는 이미 그 파일까지 적용되어 있어 칸을 더하는 머리는 다시 실행하지 않는다. 주인 칸을 비운 줄을 심으면 마이그레이션 전의 줄과 같다.
 *
 * ⚠ `DATABASE_URL` 이 있을 때만 실행되고, 테넌트를 통째로 비운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const MIGRATION = join(import.meta.dirname, "../../../supabase/migrations/20261121000000_person_agent.sql");

/** 마이그레이션의 걷는 몸. 표시 사이의 글이다 */
const cleanup = (): string =>
{
    const text = readFileSync(MIGRATION, "utf8");
    const start = text.indexOf("-- 걷기 시작");
    const end = text.indexOf("-- 걷기 끝");

    if (start < 0 || end < start)
    {
        throw new Error("마이그레이션에 걷기 표시가 없어요");
    }

    return text.slice(start, end);
};

const at = "2026-11-06T00:00:00.000Z";
const id = (): string => crypto.randomUUID();

const hired = async (store: Store, tenantId: string, config: AgentConfig, owner?: string): Promise<{ readonly agentId: string; readonly instanceId: string }> =>
{
    const agent = await store.createAgent(tenantId, { id: id(), config, now: at, ...(owner === undefined ? {} : { createdBy: owner }) });
    const memory = await store.createMemoryStore(tenantId, { id: id(), name: config.name, createdAt: at });
    const instance = await store.hire(tenantId, { id: id(), agentId: agent.id, name: config.name, home: `/homes/${config.name}`, memoryStoreId: memory.id, hiredAt: at, ...(owner === undefined ? {} : { hiredBy: owner }) });

    return { agentId: agent.id, instanceId: instance?.id ?? "" };
};

describe.skipIf(url === undefined)("Postgres 의 마이그레이션 20261121000000", () =>
{
    it("마이그레이션: 주인 없는 정의 · 고용한 에이전트와 그것을 가리키는 프로젝트의 줄 · 트리거는 지워지고 하모니는 남는다. 프로젝트를 만든 사람이 아닌 사람이 고용한 에이전트의 초대 줄과 그 트리거도 걷힌다", async () =>
    {
        const client = new pg.Client({ connectionString: url });

        await client.connect();
        await client.query("truncate os.tenant cascade");

        const store = postgresStore(url ?? "");

        opened.push(store);

        const tenant = id();

        await store.ensureTenant({ id: tenant, name: "옛 조직" }, at);

        const maker = (await store.ensureMember(tenant, { userId: id(), role: "owner", name: "만든 이" })).userId;
        const harmony = await hired(store, tenant, harmonyConfig());
        const orphan = await hired(store, tenant, blankConfig("옛 비서"));
        const leader = await hired(store, tenant, blankConfig("옛 코디네이터"));
        const owned = await hired(store, tenant, blankConfig("내 비서"), maker);
        const other = (await store.ensureMember(tenant, { userId: id(), role: "member", name: "동료" })).userId;
        const borrowed = await hired(store, tenant, blankConfig("동료의 비서"), other);
        // 사람마다의 기본 프로젝트(20261120001000): 하모니가 코디네이터이고 그 사람이 사람 줄로 초대돼 있다. 걷기가 건드리지 않는다(지우지 못하게 트리거가 막는다)
        const home = await store.ensureDefaultProject(tenant, { id: id(), name: "기본 프로젝트", createdAt: at, createdBy: other, pinned: true, coordinator: { type: "instance", instanceId: harmony.instanceId }, visibility: "private", purpose: "" });

        await store.inviteToProject(tenant, home?.id ?? "", { type: "user", userId: other }, at);

        // 하모니가 맡기 전의 옛 프로젝트: 코디네이터가 주인 없는 고용한 에이전트이고, 그 에이전트를 더해 트리거가 섰다
        const project = await store.createProject(tenant, { id: id(), name: "옛 프로젝트", createdAt: at, createdBy: maker, pinned: false, coordinator: { type: "instance", instanceId: leader.instanceId } });
        const projectId = project?.id ?? "";

        await store.inviteToProject(tenant, projectId, { type: "instance", instanceId: orphan.instanceId }, at);
        await store.inviteToProject(tenant, projectId, { type: "instance", instanceId: owned.instanceId }, at);
        await store.inviteToProject(tenant, projectId, { type: "instance", instanceId: borrowed.instanceId }, at);
        await store.addProjectTriggers(tenant, [
            { id: id(), projectId, instanceId: orphan.instanceId, kind: "webhook", message: "웹훅이 왔어요", enabled: true, fromTemplate: false, createdAt: at },
            { id: id(), projectId, instanceId: borrowed.instanceId, kind: "webhook", message: "동료의 비서를 깨워요", enabled: true, fromTemplate: false, createdAt: at },
        ]);
        const keptTrigger = (await store.addProjectTriggers(tenant, [{ id: id(), projectId, instanceId: owned.instanceId, kind: "webhook", message: "내 비서를 깨워요", enabled: true, fromTemplate: false, createdAt: at }]))?.[0]?.id;

        const session = id();

        await store.createSession({ id: session, tenantId: tenant, header: { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: at, sdkVersion: "0" }, createdAt: at, instanceId: orphan.instanceId, agentId: orphan.agentId, agentVersion: 1 });

        await client.query("begin");
        await client.query(cleanup());
        await client.query("commit");
        await client.end();

        expect((await store.listAgents(tenant)).map((row) => row.id).sort()).toEqual([harmony.agentId, owned.agentId, borrowed.agentId].sort());
        expect((await store.listAgentInstances(tenant)).map((row) => row.id).sort()).toEqual([harmony.instanceId, owned.instanceId, borrowed.instanceId].sort());

        const cleaned = await store.getProject(tenant, projectId);

        expect(cleaned?.coordinator).toEqual({ type: "instance", instanceId: harmony.instanceId });
        expect(cleaned?.invitees.map((row) => (row.type === "instance" ? row.instanceId : row.userId))).toEqual([owned.instanceId]);
        expect((await store.listProjectTriggers(tenant, projectId)).map((row) => row.id)).toEqual([keptTrigger]);
        expect(await store.getSession(tenant, session)).toBeUndefined();

        const kept = await store.getProject(tenant, home?.id ?? "");

        expect(kept?.coordinator).toEqual({ type: "instance", instanceId: harmony.instanceId });
        expect(kept?.invitees.map((row) => (row.type === "user" ? row.userId : row.instanceId))).toContain(other);
    });
});
