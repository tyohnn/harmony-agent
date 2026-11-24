import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { harmonyConfig } from "@os-playground/agents";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 하모니는 조직마다 하나라는 마이그레이션(2026-11-24, `20261124000000_managed_agent_unique.sql`). `DATABASE_URL` 이 있을 때만 실행된다.
 *
 * 그 서버에 새 DB 를 하나 세워 이 파일 앞까지의 마이그레이션을 적용하고, 운영에서 본 두 꼴(정의 1 · 고용 2, 정의 2 · 고용 2)의 하모니를 SQL 로 심은 뒤 이 파일을
 * 적용해 하모니가 조직마다 하나로 남고 가리키던 줄이 그리로 옮겨졌는지 잰다. 적용한 뒤에는 유일 색인이 있어 중복을 심을 수 없기 때문이다(`postgres-drop-teams.test.ts` 와 같은 꼴).
 *
 * ⚠ 세운 DB 는 끝나면 지운다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const MIGRATIONS = join(import.meta.dirname, "../../../supabase/migrations");
const STUB = join(import.meta.dirname, "../../../supabase/local/supabase-stub.sql");
const UNIQUE = "20261124000000_managed_agent_unique.sql";

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

const connect = async (connectionString: string | undefined): Promise<pg.Client> =>
{
    const client = new pg.Client({ connectionString });

    await client.connect();

    return client;
};

/** 같은 서버의 다른 DB 주소 */
const databaseUrl = (name: string): string =>
{
    const parsed = new URL(url ?? "");

    parsed.pathname = `/${name}`;

    return parsed.toString();
};

/** 하모니 정의 하나를 SQL 로 심는다. 지금의 포트는 이 마이그레이션의 칸(`managed`)에 쓰므로 쓰지 않는다 */
const harmonyDefinition = async (client: pg.Client, tenantId: string, createdAt: string): Promise<string> =>
{
    const id = crypto.randomUUID();

    await client.query("insert into os.agent (id, tenant_id, version, created_at, updated_at) values ($1, $2, 1, $3, $3)", [id, tenantId, createdAt]);
    await client.query("insert into os.agent_version (agent_id, tenant_id, version, config, created_at) values ($1, $2, 1, $3, $4)", [id, tenantId, JSON.stringify(harmonyConfig()), createdAt]);

    return id;
};

const harmonyInstance = async (client: pg.Client, store: PostgresStore, tenantId: string, agentId: string, hiredAt: string): Promise<string> =>
{
    const id = crypto.randomUUID();
    const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name: "하모니", createdAt: hiredAt });

    await client.query(
        "insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at) values ($1, $2, $3, '하모니', '/homes/하모니', $4, $5)",
        [id, tenantId, agentId, memory.id, hiredAt],
    );

    return id;
};

describe.skipIf(url === undefined)("Postgres 에서 하모니를 조직마다 하나로", () =>
{
    it("이미 하모니가 둘인 조직(정의 1 · 고용 2, 정의 2 · 고용 2)은 먼저 만든 정의와 그 정의의 먼저 고용한 줄만 남기고 나머지를 보관하며, 코디네이터 · 구성원 · 작업의 담당자와 후보를 남긴 하모니로 옮긴 뒤 색인을 건다 — 지우지 않고, 한 일의 기록(만든 이 · 끝낸 이 · 쓴 이)은 바꾸지 않는다", async () =>
    {
        const name = `os_managed_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
        const admin = await connect(databaseUrl("postgres"));

        await admin.query(`create database ${name}`);

        try
        {
            const scratch = await connect(databaseUrl(name));
            const store = postgresStore(databaseUrl(name));

            opened.push(store);

            try
            {
                await scratch.query(readFileSync(STUB, "utf8"));

                for (const file of readdirSync(MIGRATIONS).filter((each) => each.endsWith(".sql") && each < UNIQUE).sort())
                {
                    await scratch.query(readFileSync(join(MIGRATIONS, file), "utf8"));
                }

                // 조직 하나: 정의 1 · 고용 2. 나중에 고용한 줄이 프로젝트의 코디네이터이고 다른 프로젝트의 구성원이며 채널에 말을 남겼다(덧붙이기만 하는 표라 남는다)
                const one = crypto.randomUUID();

                await store.ensureTenant({ id: one, name: "하나" }, "2026-11-20T00:00:00.000Z");

                const oneMaker = (await store.ensureMember(one, { userId: crypto.randomUUID(), role: "owner", name: "주인" })).userId;
                const oneDefinition = await harmonyDefinition(scratch, one, "2026-11-20T00:00:00.000Z");
                const oneFirst = await harmonyInstance(scratch, store, one, oneDefinition, "2026-11-20T00:00:01.000Z");
                const oneSecond = await harmonyInstance(scratch, store, one, oneDefinition, "2026-11-20T00:00:02.000Z");
                const oneProject = await store.createProject(one, { id: crypto.randomUUID(), name: "가을 캠페인", createdAt: "2026-11-20T00:00:03.000Z", createdBy: oneMaker, pinned: false, coordinator: { type: "instance", instanceId: oneSecond } });
                const oneOther = await store.createProject(one, { id: crypto.randomUUID(), name: "겨울 캠페인", createdAt: "2026-11-20T00:00:03.000Z", createdBy: oneMaker, pinned: false, coordinator: { type: "instance", instanceId: oneFirst } });

                await store.inviteToProject(one, oneOther?.id ?? "", { type: "instance", instanceId: oneSecond }, "2026-11-20T00:00:04.000Z");

                const said = await store.addChannelMessage(one, { id: crypto.randomUUID(), channel: { kind: "project", projectId: oneProject?.id ?? "" }, author: { type: "instance", instanceId: oneSecond }, text: "하모니의 말", at: "2026-11-20T00:00:05.000Z" });
                // 나중 줄이 작업을 만들고 맡았으며 스레드를 끝냈다. 맡은 자리는 옮기고 한 일의 기록(만든 이 · 끝낸 이)은 그대로 둔다
                const task = crypto.randomUUID();

                await scratch.query(
                    `insert into os.task (id, tenant_id, project_id, depth, title, status, assignee_agent_instance_id, candidate_agent_instance_id, ordinal, created_by_agent_instance_id, created_at, updated_at)
                     values ($1, $2, $3, 1, '카피 쓰기', 'in_progress', $4, $4, 0, $4, now(), now())`,
                    [task, one, oneProject?.id, oneSecond],
                );
                await scratch.query("insert into os.thread_closure (message_id, tenant_id, at, by_agent_instance_id, result) values ($1, $2, now(), $3, '끝냈어요')", [said?.id, one, oneSecond]);

                // 다른 조직: 정의 2(0.8초 차이) · 고용 2. 나중 정의의 고용이 더 먼저 고용됐고 코디네이터다. 두 고용이 한 프로젝트의 구성원이다
                const two = crypto.randomUUID();

                await store.ensureTenant({ id: two, name: "둘" }, "2026-11-20T00:00:00.000Z");

                const twoMaker = (await store.ensureMember(two, { userId: crypto.randomUUID(), role: "owner", name: "주인" })).userId;
                const twoEarly = await harmonyDefinition(scratch, two, "2026-11-20T00:00:00.000Z");
                const twoLate = await harmonyDefinition(scratch, two, "2026-11-20T00:00:00.800Z");
                const twoOfLate = await harmonyInstance(scratch, store, two, twoLate, "2026-11-20T00:00:01.000Z");
                const twoOfEarly = await harmonyInstance(scratch, store, two, twoEarly, "2026-11-20T00:00:02.000Z");
                const twoProject = await store.createProject(two, { id: crypto.randomUUID(), name: "봄 캠페인", createdAt: "2026-11-20T00:00:03.000Z", createdBy: twoMaker, pinned: false, coordinator: { type: "instance", instanceId: twoOfLate } });

                await store.inviteToProject(two, twoProject?.id ?? "", { type: "instance", instanceId: twoOfLate }, "2026-11-20T00:00:04.000Z");
                await store.inviteToProject(two, twoProject?.id ?? "", { type: "instance", instanceId: twoOfEarly }, "2026-11-20T00:00:04.000Z");

                await scratch.query(readFileSync(join(MIGRATIONS, UNIQUE), "utf8"));

                const live = async (tenantId: string): Promise<{ readonly agents: ReadonlyArray<string>; readonly instances: ReadonlyArray<string> }> => ({
                    agents: (await scratch.query<{ id: string }>("select id from os.agent where tenant_id = $1 and not archived and managed = 'harmony'", [tenantId])).rows.map((row) => row.id),
                    instances: (await scratch.query<{ id: string }>("select id from os.agent_instance where tenant_id = $1 and status <> 'archived' and managed = 'harmony'", [tenantId])).rows.map((row) => row.id),
                });

                // 정의 1 · 고용 2: 먼저 고용한 줄이 남고 나중 줄은 보관되며, 가리키던 줄은 남은 하모니로 옮긴다
                expect(await live(one)).toEqual({ agents: [oneDefinition], instances: [oneFirst] });
                expect((await store.getAgentInstance(one, oneSecond))?.status).toBe("archived");
                expect((await store.getProject(one, oneProject?.id ?? ""))?.coordinator).toEqual({ type: "instance", instanceId: oneFirst });
                expect((await store.getProject(one, oneOther?.id ?? ""))?.invitees.filter((each) => each.type === "instance").map((each) => (each.type === "instance" ? each.instanceId : ""))).toEqual([oneFirst]);
                // ⚠ 채널 메시지는 덧붙이기만 하는 표라 쓴 이를 옮기지 않고 보관한 하모니의 말로 남는다
                expect((await scratch.query<{ author: string }>("select author_agent_instance_id as author from os.channel_message where id = $1", [said?.id])).rows[0]?.author).toBe(oneSecond);

                const moved = (await scratch.query<{ assignee: string; candidate: string; creator: string }>(
                    "select assignee_agent_instance_id as assignee, candidate_agent_instance_id as candidate, created_by_agent_instance_id as creator from os.task where id = $1",
                    [task],
                )).rows[0];

                expect(moved).toEqual({ assignee: oneFirst, candidate: oneFirst, creator: oneSecond });
                expect((await scratch.query<{ by: string }>("select by_agent_instance_id as by from os.thread_closure where message_id = $1", [said?.id])).rows[0]?.by).toBe(oneSecond);

                // 정의 2 · 고용 2: 먼저 만든 정의와 그 정의의 고용이 남는다(다른 정의의 고용이 더 먼저 고용됐어도). 남은 하모니가 이미 구성원인 프로젝트의 줄은 옮기지 않고 둔다
                expect(await live(two)).toEqual({ agents: [twoEarly], instances: [twoOfEarly] });
                expect((await store.getAgent(two, twoLate))?.archived).toBe(true);
                expect((await store.getAgentInstance(two, twoOfLate))?.status).toBe("archived");
                expect((await store.getProject(two, twoProject?.id ?? ""))?.coordinator).toEqual({ type: "instance", instanceId: twoOfEarly });
                expect((await scratch.query("select 1 from os.project_invitee where project_id = $1 and agent_instance_id in ($2, $3)", [twoProject?.id, twoOfLate, twoOfEarly])).rowCount).toBe(2);

                // 아무것도 지우지 않았다
                expect((await scratch.query("select 1 from os.agent where managed = 'harmony'")).rowCount).toBe(3);
                expect((await scratch.query("select 1 from os.agent_instance where managed = 'harmony'")).rowCount).toBe(4);

                // 색인이 걸려 보관하지 않은 하모니를 더 세우지 못하고, 포트는 남은 하모니를 돌려준다
                await expect(scratch.query(
                    "insert into os.agent_instance (id, tenant_id, agent_id, name, home, memory_store_id, hired_at, managed) select $1, tenant_id, agent_id, name, home, memory_store_id, now(), managed from os.agent_instance where id = $2",
                    [crypto.randomUUID(), oneFirst],
                )).rejects.toThrow("agent_instance_managed_unique");

                const memory = await store.createMemoryStore(one, { id: crypto.randomUUID(), name: "하모니", createdAt: "2026-11-24T00:00:00.000Z" });

                expect((await store.hire(one, { id: crypto.randomUUID(), agentId: oneDefinition, name: "하모니", home: "/homes/하모니", memoryStoreId: memory.id, hiredAt: "2026-11-24T00:00:00.000Z" }))?.id).toBe(oneFirst);
            }
            finally
            {
                // ⚠ DB 를 지우기 전에 풀을 닫는다. 열린 연결이 강제로 끊기면 풀이 오류를 낸다
                await store.close();
                opened.splice(opened.indexOf(store), 1);
                await scratch.end();
            }
        }
        finally
        {
            await admin.query(`drop database ${name} with (force)`);
            await admin.end();
        }
    // ⚠ 새 DB 에 마이그레이션을 모두 붓는다. 나란히 도는 turbo 에서는 기본 5초를 넘는다(`postgres-drop-teams.test.ts` 와 같다)
    }, 120_000);
});
