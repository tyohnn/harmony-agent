import pg from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { harmonyConfig } from "@os-playground/agents";
import { coordinatorIn } from "@os-playground/agents/contract";

import { postgresStore, type PostgresStore } from "./postgres-store";

/**
 * 기본 프로젝트의 표(2026-11-20, `20261120001000_default_project.sql`). 사람마다 하나는 DB 의 계약(`contract-default-projects.ts`)이 메모리 DB 와 함께 재고,
 * 여기서는 Postgres 만 갖는 것을 잰다: 지우기 · 바꾸기를 막는 트리거와 이미 있는 사람을 채우는 함수, 그리고 조직을 세울 때 「전체」 팀을 세우지 않는 것(2026-11-20). `DATABASE_URL` 이 있을 때만 실행된다.
 *
 * ⚠ 테스트마다 테넌트를 통째로 비운다. 다른 일에 쓰는 DB 를 가리키지 않는다.
 */
const url = process.env["DATABASE_URL"];
const opened: Array<PostgresStore> = [];
const at = "2026-11-20T01:00:00.000Z";

afterAll(async () =>
{
    await Promise.all(opened.map((store) => store.close()));
});

/** 빈 DB 와 SQL 을 바로 보내는 연결. 연결은 테스트가 닫는다 */
const fresh = async (): Promise<{ readonly store: PostgresStore; readonly client: pg.Client }> =>
{
    const store = postgresStore(url ?? "");
    const client = new pg.Client({ connectionString: url });

    opened.push(store);
    await client.connect();
    await client.query("truncate os.tenant cascade");

    return { store, client };
};

/** 조직 하나와 그 조직의 사람 · 하모니를 세운다. 하모니는 운영이 관리하는 에이전트 정의를 가리키는 고용한 에이전트다 */
const organization = async (store: PostgresStore, name: string): Promise<{ readonly tenantId: string; readonly harmony: string; readonly person: string }> =>
{
    const tenantId = crypto.randomUUID();

    await store.ensureTenant({ id: tenantId, name }, at);

    const person = (await store.ensureMember(tenantId, { userId: crypto.randomUUID(), role: "owner", name: "주인" }, at)).userId;
    const definition = await store.createAgent(tenantId, { id: crypto.randomUUID(), config: harmonyConfig(), now: at });
    const memory = await store.createMemoryStore(tenantId, { id: crypto.randomUUID(), name: "하모니", createdAt: at });
    const harmony = await store.hire(tenantId, { id: crypto.randomUUID(), agentId: definition.id, name: "하모니", home: "/homes/하모니", memoryStoreId: memory.id, hiredAt: at });

    return { tenantId, harmony: harmony?.id ?? "", person };
};

describe.skipIf(url === undefined)("Postgres 의 기본 프로젝트", () =>
{
    it("기본 프로젝트는 지우거나 보관하지 못한다 — 하모니와 이야기할 자리가 늘 남게", async () =>
    {
        const { store, client } = await fresh();
        const { tenantId, harmony, person } = await organization(store, "가");
        const made = await store.ensureDefaultProject(tenantId, { id: crypto.randomUUID(), name: "기본 프로젝트", createdAt: at, createdBy: person, pinned: true, coordinator: { type: "instance", instanceId: harmony }, visibility: "private" });
        const other = await coordinatorIn(store, tenantId, "카피");
        const plain = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "가을 캠페인", createdAt: at, createdBy: person, pinned: false, coordinator: other });

        try
        {
            await expect(client.query("delete from os.project where id = $1", [made?.id])).rejects.toThrow("기본 프로젝트는 지우지 못해요");
            await expect(client.query("update os.project set is_default = false where id = $1", [made?.id])).rejects.toThrow("기본 프로젝트인지와 그 사람은 바꾸지 못해요");
            await expect(client.query("update os.project set is_default = true where id = $1", [plain?.id])).rejects.toThrow("기본 프로젝트인지와 그 사람은 바꾸지 못해요");
            await expect(client.query("update os.project set created_by = $2 where id = $1", [made?.id, crypto.randomUUID()])).rejects.toThrow();
            // ⚠ 사람마다 하나는 부분 유일 색인이 지킨다
            await expect(client.query(
                "insert into os.project (id, tenant_id, name, created_at, coordinator_agent_instance_id, created_by, is_default) values ($1, $2, '둘째', now(), $3, $4, true)",
                [crypto.randomUUID(), tenantId, harmony, person],
            )).rejects.toThrow();

            expect(await store.getProject(tenantId, made?.id ?? "")).toMatchObject({ isDefault: true, createdBy: person });

            // ⚠ 이름 · 고정 · 목적은 고친다. 조직을 지울 때의 연쇄는 지난다
            expect(await store.updateProject(tenantId, made?.id ?? "", { purpose: "하모니와 이야기하는 자리" })).toMatchObject({ purpose: "하모니와 이야기하는 자리", isDefault: true });
            await client.query("delete from os.tenant where id = $1", [tenantId]);
            expect((await client.query("select 1 from os.project where id = $1", [made?.id])).rowCount).toBe(0);
        }
        finally
        {
            await client.end();
        }
    });

    it("조직을 세워도 「전체」 팀은 서지 않는다", async () =>
    {
        const { store, client } = await fresh();
        const { tenantId } = await organization(store, "가");

        await store.ensureMember(tenantId, { userId: crypto.randomUUID(), role: "member", name: "동료" }, at);

        try
        {
            const teams = (await client.query<{ n: number }>("select count(*)::integer as n from os.team where tenant_id = $1", [tenantId])).rows[0]?.n;
            const members = (await client.query<{ n: number }>("select count(*)::integer as n from os.team_member where tenant_id = $1", [tenantId])).rows[0]?.n;

            expect([teams, members]).toEqual([0, 0]);
        }
        finally
        {
            await client.end();
        }
    });

    it("걷은 팀 채널을 가리키는 세션(머리의 채널이 팀 · 뿌리가 팀 채널의 메시지)은 마이그레이션이 그 이벤트와 함께 지운다 — 옛 비공개 팀 채널의 대화가 조직 전체에 열리지 않게", async () =>
    {
        const { store, client } = await fresh();
        const { tenantId, harmony, person } = await organization(store, "가");
        const project = await store.createProject(tenantId, { id: crypto.randomUUID(), name: "가을 캠페인", createdAt: at, createdBy: person, pinned: false, coordinator: { type: "instance", instanceId: harmony } });
        const teamId = crypto.randomUUID();
        const teamRoot = crypto.randomUUID();
        const header = (channel?: string) => ({ kind: "header", version: 1, prompt: "정리해 줘", model: "m", recordedAt: at, sdkVersion: "0", ...(channel === undefined ? {} : { channel: { key: channel } }) }) as const;

        try
        {
            // ⚠ 팀 채널의 줄은 포트가 더 쓰지 않아 SQL 로 넣는다(옛 줄의 흉내)
            await client.query("insert into os.team (id, tenant_id, name, slug, created_at) values ($1, $2, '비밀 팀', '비밀-팀', now())", [teamId, tenantId]);
            await client.query("insert into os.channel_message (id, tenant_id, team_id, author_user_id, text, at) values ($1, $2, $3, $4, '인수 대상', now())", [teamRoot, tenantId, teamId, person]);

            const projectRoot = await store.addChannelMessage(tenantId, { id: crypto.randomUUID(), channel: { kind: "project", projectId: project?.id ?? "" }, author: { type: "user", userId: person }, text: "프로젝트의 말", at });
            const teamChannel = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(`team:${teamId}`), instanceId: harmony, createdAt: at });
            const teamThread = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(), instanceId: harmony, createdAt: at });
            const projectThread = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(), instanceId: harmony, threadId: projectRoot?.id ?? "", createdAt: at });
            const projectChannel = await store.createSession({ id: crypto.randomUUID(), tenantId, header: header(`project:${project?.id ?? ""}`), instanceId: harmony, createdAt: at });

            await client.query("update os.session set thread_id = $2 where id = $1", [teamThread.id, teamRoot]);
            await store.appendEvent(teamChannel.id, { kind: "event", at: 1, event: { kind: "user.said", text: "인수 대상을 정리해 줘" } }, at);

            const dropped = (await client.query<{ dropped: number }>("select os.drop_team_channel_sessions() as dropped")).rows[0]?.dropped;
            const left = (await client.query<{ id: string }>("select id from os.session where tenant_id = $1", [tenantId])).rows.map((row) => row.id);
            const events = (await client.query("select 1 from os.session_event where session_id = $1", [teamChannel.id])).rowCount;

            expect(dropped).toBe(2);
            expect(left.sort()).toEqual([projectThread.id, projectChannel.id].sort());
            expect(events).toBe(0);
            expect((await client.query<{ dropped: number }>("select os.drop_team_channel_sessions() as dropped")).rows[0]?.dropped).toBe(0);
        }
        finally
        {
            await client.end();
        }
    });

    it("이미 있는 사람마다 기본 프로젝트가 채워진다(마이그레이션)", async () =>
    {
        const { store, client } = await fresh();
        const first = await organization(store, "가");
        const second = await organization(store, "나");
        const peer = (await store.ensureMember(first.tenantId, { userId: crypto.randomUUID(), role: "member", name: "동료" }, at)).userId;
        const gone = (await store.ensureMember(first.tenantId, { userId: crypto.randomUUID(), role: "member", name: "떠난 이" }, at)).userId;
        // ⚠ 하모니가 아직 없는 조직은 건너뛴다. 서버가 뜰 때 커널이 하모니를 고용하며 채운다
        const bare = crypto.randomUUID();

        await store.ensureTenant({ id: bare, name: "다" }, at);
        await store.ensureMember(bare, { userId: crypto.randomUUID(), role: "owner", name: "주인" }, at);
        await store.removeMember(first.tenantId, gone, at);
        // ⚠ 이미 기본 프로젝트가 있는 사람은 둘째를 받지 않는다
        const kept = await store.ensureDefaultProject(second.tenantId, { id: crypto.randomUUID(), name: "기본 프로젝트", createdAt: at, createdBy: second.person, pinned: true, coordinator: { type: "instance", instanceId: second.harmony }, visibility: "private" });

        try
        {
            const filled = (await client.query<{ filled: number }>("select os.fill_default_projects() as filled")).rows[0]?.filled;
            const again = (await client.query<{ filled: number }>("select os.fill_default_projects() as filled")).rows[0]?.filled;
            const defaults = (tenantId: string): Promise<ReadonlyArray<{ readonly createdBy: string; readonly coordinator: unknown; readonly visibility?: string; readonly invitees: ReadonlyArray<unknown> }>> =>
                store.listProjects(tenantId).then((projects) => projects.filter((project) => project.isDefault === true));

            expect(filled).toBe(2);
            expect(again).toBe(0);
            expect((await defaults(first.tenantId)).map((project) => project.createdBy).sort()).toEqual([first.person, peer].sort());
            expect(await defaults(first.tenantId)).toEqual(expect.arrayContaining([
                expect.objectContaining({ createdBy: peer, coordinator: { type: "instance", instanceId: first.harmony }, visibility: "private", invitees: [expect.objectContaining({ type: "user", userId: peer })] }),
            ]));
            expect((await defaults(second.tenantId)).map((project) => project.createdBy)).toEqual([second.person]);
            expect((await defaults(second.tenantId))[0]).toMatchObject({ createdBy: kept?.createdBy });
            expect(await defaults(bare)).toEqual([]);
            // ⚠ 채운 프로젝트에는 그 프로젝트 공간도 선다
            expect((await client.query("select 1 from os.drive_space s join os.project p on p.id = s.project_id where p.tenant_id = $1 and p.is_default", [first.tenantId])).rowCount).toBe(2);
        }
        finally
        {
            await client.end();
        }
    });
});
