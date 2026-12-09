import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { storeContract } from "@os-playground/agents/contract";

import { fileStore } from "./file-store";

const scratch = mkdtempSync(join(tmpdir(), "store-file-"));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

storeContract("파일", async () => fileStore(mkdtempSync(join(scratch, "ledger-"))));

describe("파일 DB", () =>
{
    it("다시 열어도 세션 · 이벤트 · 정의가 그대로 돌아온다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "reopen-"));
        const tenantId = "00000000-0000-4000-8000-0000000000aa";
        const first = fileStore(dir);

        await first.ensureTenant({ id: tenantId, name: "가" });
        await first.createSession({ id: "11111111-1111-4111-8111-111111111111", tenantId, header: { kind: "header", version: 1, prompt: "하나", model: "m", recordedAt: "2026-11-04T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-04T00:00:00.000Z" });
        await first.appendEvent("11111111-1111-4111-8111-111111111111", { kind: "event", at: 1, event: { kind: "user.said", text: "하나" } }, "2026-11-04T00:00:01.000Z");

        const reopened = fileStore(dir);

        expect((await reopened.getSession(tenantId, "11111111-1111-4111-8111-111111111111"))?.updatedAt).toBe("2026-11-04T00:00:01.000Z");
        expect(await reopened.readEvents("11111111-1111-4111-8111-111111111111")).toEqual([{ kind: "event", at: 1, event: { kind: "user.said", text: "하나" } }]);
    });

    it("조직의 로그에 덧붙여도 상태 파일(ledger.json)을 다시 쓰지 않고, 다시 열면 번호와 커서가 이어진다 — 이벤트마다 상태 전체를 쓰면 쓰기가 몰릴 때 서버가 멈춘다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "tenant-log-"));
        const tenantId = "00000000-0000-4000-8000-0000000000cc";
        const first = fileStore(dir);

        await first.ensureTenant({ id: tenantId, name: "가" });

        const before = statSync(join(dir, "ledger.json"));

        for (let index = 0; index < 20; index += 1)
        {
            await first.appendTenantEvent(tenantId, { kind: "session.event", topics: [`session:${index}`, "shell"], at: "2026-11-19T00:00:00.000Z" });
        }

        const after = statSync(join(dir, "ledger.json"));

        expect([after.size, after.mtimeMs, after.ino]).toEqual([before.size, before.mtimeMs, before.ino]);

        await first.advanceLogCursor("thread-notes", tenantId, 0, 12);

        const reopened = fileStore(dir);

        expect((await reopened.appendTenantEvent(tenantId, { kind: "message.posted", topics: ["channel:team:t1"], at: "2026-11-19T00:00:01.000Z" })).seq).toBe(21);
        expect((await reopened.readTenantEvents(tenantId, 19)).events.map((event) => event.seq)).toEqual([20, 21]);
        expect(await reopened.readLogCursor("thread-notes", tenantId)).toBe(12);
    });

    it("두 서버가 같은 폴더를 열면 한쪽이 쓴 것을 다른 쪽이 다음 부름에 읽고, 그 위에 이어 쓴다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "shared-"));
        const tenantId = "00000000-0000-4000-8000-0000000000bb";
        const shell = fileStore(dir);
        const console = fileStore(dir);

        await shell.ensureTenant({ id: tenantId, name: "가" });
        await console.savePublisher({ id: "22222222-2222-4222-8222-222222222222", userId: "33333333-3333-4333-8333-333333333333", displayName: "콘솔", now: "2026-11-06T00:00:00.000Z" });

        expect(await shell.publisherOfUser("33333333-3333-4333-8333-333333333333")).toMatchObject({ displayName: "콘솔" });
        expect(await console.listTenants()).toEqual(expect.arrayContaining([expect.objectContaining({ id: tenantId })]));

        await shell.savePublisher({ id: "22222222-2222-4222-8222-222222222222", userId: "33333333-3333-4333-8333-333333333333", displayName: "창", now: "2026-11-06T01:00:00.000Z" });

        expect(await console.publisherOfUser("33333333-3333-4333-8333-333333333333")).toMatchObject({ displayName: "창" });
        expect(shell.kind).toBe("file");
    });

    it("다른 서버가 DB 파일을 바꿔 DB 를 다시 지어도 실행되는 os 창구의 턴과 그 호출은 남는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "system-turn-"));
        const tenantId = "00000000-0000-4000-8000-0000000000cc";
        const sessionId = "66666666-6666-4666-8666-666666666666";
        const turnId = "77777777-7777-4777-8777-777777777777";
        const now = new Date("2026-11-06T00:00:00.000Z");
        const shell = fileStore(dir);

        await shell.ensureTenant({ id: tenantId, name: "가" });
        await shell.createSession({ id: sessionId, tenantId, header: { kind: "header", version: 1, prompt: "하나", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0" }, createdAt: "2026-11-06T00:00:00.000Z" });
        await shell.openSystemTurn(tenantId, { turnId, sessionId, instanceId: "i1", tools: ["drive.write"], principal: { kind: "system", via: "channel" }, expiresAt: "2026-11-06T06:00:00.000Z" });
        await shell.expectSystemCall(tenantId, turnId, "tu1", "키", false);

        await new Promise((resolve) => setTimeout(resolve, 20));
        await fileStore(dir).savePublisher({ id: "22222222-2222-4222-8222-222222222222", userId: "33333333-3333-4333-8333-333333333333", displayName: "콘솔", now: "2026-11-06T00:00:00.000Z" });

        expect(await shell.publisherOfUser("33333333-3333-4333-8333-333333333333")).toMatchObject({ displayName: "콘솔" });
        expect(await shell.getSystemTurn(tenantId, sessionId, turnId, now)).toMatchObject({ turnId });
        expect(await shell.takeSystemCall(tenantId, turnId, "tu1", "키")).toBe(true);
    });

    it("코디네이터가 없거나 사람인 옛 프로젝트가 DB 파일에 있으면 채우지 않고 그 프로젝트의 번호를 알리며 던진다", () =>
    {
        const tenantId = "00000000-0000-4000-8000-0000000000aa";
        const bare = "22222222-2222-4222-8222-222222222222";
        const human = "33333333-3333-4333-8333-333333333333";
        const at = "2026-11-04T00:00:00.000Z";
        const ledger = (projects: Record<string, unknown>): string => JSON.stringify({ tenants: { [tenantId]: { id: tenantId, name: "가" } }, sessions: {}, projects, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {} });
        const open = (projects: Record<string, unknown>): unknown =>
        {
            const dir = mkdtempSync(join(scratch, "stray-coordinator-"));

            writeFileSync(join(dir, "ledger.json"), ledger(projects));

            return fileStore(dir);
        };

        expect(() => open({ [bare]: { id: bare, tenantId, name: "할일 앱", createdAt: at, pinned: true, messages: [] } })).toThrow(bare);
        expect(() => open({ [human]: { id: human, tenantId, name: "캠페인", createdAt: at, pinned: true, messages: [], coordinator: { type: "user", userId: "u" } } })).toThrow(human);
    });

    it("12b 전에 쓴 DB 를 열면 프로젝트는 공개이고, 범위 없이 적은 기억은 조직 공개로 읽히며 그 범위에 이어 쓴다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "before-12b-"));
        const tenantId = "00000000-0000-4000-8000-0000000000aa";
        const projectId = "55555555-5555-4555-8555-555555555555";
        const storeId = "66666666-6666-4666-8666-666666666666";
        const at = "2026-11-05T00:00:00.000Z";
        const actor = { type: "session_actor", sessionId: "s" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: { [tenantId]: { id: tenantId, name: "가" } },
            sessions: {},
            agents: {},
            versions: {},
            instances: {},
            projects: { [projectId]: { id: projectId, tenantId, name: "캠페인", createdAt: at, pinned: false, messages: [], coordinator: { type: "instance", instanceId: "77777777-7777-4777-8777-777777777777" } } },
            memoryStores: { [storeId]: { id: storeId, tenantId, name: "카피", createdAt: at } },
            memories: { [storeId]: { "MEMORY.md": { storeId, path: "MEMORY.md", content: "지난 기억", updatedAt: at } } },
            memoryLog: { [storeId]: [{ id: "v1", storeId, path: "MEMORY.md", operation: "created", content: "지난 기억", actor, createdAt: at }] },
        }));

        const store = fileStore(dir);

        expect((await store.getProject(tenantId, projectId))?.visibility).toBe("public");
        expect(await store.listMemories(tenantId, storeId, "org")).toEqual([{ storeId, scope: "org", path: "MEMORY.md", content: "지난 기억", updatedAt: at }]);
        expect(await store.writeMemory(tenantId, storeId, { id: "v2", path: "MEMORY.md", content: "지난 기억", actor: { type: "session_actor", sessionId: "s" }, now: at, scope: "org" })).toBeUndefined();
        expect((await store.memoryVersions(tenantId, storeId, "MEMORY.md", "org")).map((version) => version.id)).toEqual(["v1"]);
    });

    it("앱과 연결이 사람마다가 되기 전(2026-11-18)에 쓴 DB 를 열면 조직의 설치 줄과 사람 밖의 금고 줄은 걷히고, 조직 앱의 등록 줄과 사람의 줄은 남는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "person-only-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ab";
        const at = "2026-11-05T00:00:00.000Z";
        const row = { tenantId, appId: "sample-todo", status: "connected", sealed: "v1.old", createdAt: at, updatedAt: at };
        const install = (id: string, source?: Record<string, unknown>): Record<string, unknown> => ({ tenantId, manifest: { id, name: id, permissions: [] }, installedAt: at, updatedAt: at, ...(source === undefined ? {} : { source }) });

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: { [tenantId]: { id: tenantId, name: "가" } },
            sessions: {},
            agents: {},
            versions: {},
            instances: {},
            memoryStores: {},
            appInstallations: { [`${tenantId}/sample-todo`]: install("sample-todo"), [`${tenantId}/brand`]: install("brand", { kind: "org", createdBy: "u1" }) },
            appCredentials: {
                [`${tenantId}/sample-todo`]: row,
                [`${tenantId}/sample-todo/team:t1`]: { ...row, holder: "team:t1" },
                [`${tenantId}/sample-todo/person:u1`]: { ...row, holder: "person:u1", sealed: "v1.person" },
            },
        }));

        const store = fileStore(dir);

        expect((await store.listAppCredentials(tenantId)).map((each) => [each.holder, each.sealed])).toEqual([["person:u1", "v1.person"]]);
        expect((await store.listOrgApps(tenantId)).map((each) => each.manifest.id)).toEqual(["brand"]);

        await store.saveAppCredential(tenantId, { appId: "sample-todo", holder: "person:u2", status: "connected", sealed: "v1.u2", now: at });

        expect((await fileStore(dir).listAppCredentials(tenantId)).map((each) => each.holder)).toEqual(["person:u1", "person:u2"]);
    });

    it("범위를 다시 정하기 전에 「다시 연결(scope)」로 적힌 자격 증명은 연결됨과 받은 범위와의 차이(모자란 범위)로 읽힌다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "scope-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ad";
        const old = { tenantId, appId: "sample-todo", holder: "person:u1", status: "needs-reconnect", reason: "scope", scope: "cards.read", requiredScope: "cards.read cards.write", sealed: "v1.a.b.c", createdAt: "2026-11-05T00:00:00.000Z", updatedAt: "2026-11-05T00:00:00.000Z" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {}, appCredentials: { [`${tenantId}/sample-todo/person:u1`]: old } }));

        const read = await fileStore(dir).getAppCredential(tenantId, "sample-todo", "person:u1");

        expect(read).toEqual({ tenantId, appId: "sample-todo", holder: "person:u1", status: "connected", scope: "cards.read", missingScope: "cards.write", sealed: "v1.a.b.c", createdAt: "2026-11-05T00:00:00.000Z", updatedAt: "2026-11-05T00:00:00.000Z" });
    });

    it("팀을 걷기 전(2026-11-20)에 쓴 DB 를 열면 팀의 표와 팀 공간 · 팀 채널의 줄을 걷고, 프로젝트의 줄은 그대로 읽는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "teams-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ad";
        const teamId = "3f9a1c2b-0000-4000-8000-000000000001";
        const teamSpace = "3f9a1c2b-0000-4000-8000-000000000002";
        const projectSpace = "3f9a1c2b-0000-4000-8000-000000000003";
        const projectId = "3f9a1c2b-0000-4000-8000-000000000004";
        const at = "2026-11-05T00:01:00.000Z";

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: {}, sessions: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {},
            projects: { [projectId]: { id: projectId, tenantId, name: "캠페인", createdAt: at, createdBy: "u1", pinned: false, messages: [], originTeamId: teamId, coordinator: { type: "instance", instanceId: "77777777-7777-4777-8777-777777777777" } } },
            teams: { [teamId]: { id: teamId, tenantId, name: "마케팅", members: [], createdAt: at } },
            projectTeams: { [projectId]: [teamId] },
            spaces: { [teamSpace]: { id: teamSpace, tenantId, scope: { kind: "team", teamId }, createdAt: at }, [projectSpace]: { id: projectSpace, tenantId, scope: { kind: "project", projectId }, createdAt: at } },
            channelMessages: [{ id: "m1", tenantId, channel: { kind: "team", teamId }, author: { type: "user", userId: "u1" }, text: "팀의 말", at }, { id: "m2", tenantId, channel: { kind: "project", projectId }, author: { type: "user", userId: "u1" }, text: "프로젝트의 말", at }],
        }));

        const store = fileStore(dir);
        const project = await store.getProject(tenantId, projectId);

        expect(project).toMatchObject({ id: projectId, name: "캠페인" });
        expect(project !== undefined && ("originTeamId" in project || "teamIds" in project)).toBe(false);
        expect(await store.getChannelMessage(tenantId, "m1")).toBeUndefined();
        expect(await store.getChannelMessage(tenantId, "m2")).toMatchObject({ text: "프로젝트의 말" });
        expect(await store.getSpace(tenantId, { kind: "project", projectId })).toMatchObject({ id: projectSpace });
        // ⚠ 파일 DB 는 개발용이라 버리기만 한다. 팀 공간의 바이트는 지울 대기열에 넣지 않고, 다음 저장부터 파일에 팀의 칸이 적히지 않는다(2026-11-23)
        expect(await store.listByteSweep(tenantId, 10)).toEqual([]);
        await store.ensureTenant({ id: tenantId, name: "가" }, at);
        expect(Object.keys(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")) as Record<string, unknown>).filter((key) => /team|template/i.test(key))).toEqual([]);
    });

    it("팀과 계획이 함께 남은 옛 DB 를 열면 팀 정리와 계획 옮기기가 함께 돈다 — 팀의 계획 줄은 버리고 프로젝트의 계획 줄만 뿌리 작업이 되며, 팀 채널의 메시지를 가리키던 스레드는 비운다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "teams-plans-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ae";
        const teamId = "4f9a1c2b-0000-4000-8000-000000000001";
        const projectId = "4f9a1c2b-0000-4000-8000-000000000004";
        const at = "2026-11-05T00:01:00.000Z";
        const plan = (id: string, channel: Readonly<Record<string, string>>, threadId?: string) => ({ id, tenantId, channel, title: id, status: "pending", ordinal: 1, updatedBy: { type: "user", userId: "u1" }, createdAt: at, updatedAt: at, ...(threadId === undefined ? {} : { threadId }) });

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: {}, sessions: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {},
            projects: { [projectId]: { id: projectId, tenantId, name: "캠페인", createdAt: at, createdBy: "u1", pinned: false, messages: [], coordinator: { type: "instance", instanceId: "77777777-7777-4777-8777-777777777777" } } },
            teams: { [teamId]: { id: teamId, tenantId, name: "마케팅", members: [], createdAt: at } },
            channelMessages: [{ id: "m1", tenantId, channel: { kind: "team", teamId }, author: { type: "user", userId: "u1" }, text: "팀의 말", at }, { id: "m2", tenantId, channel: { kind: "project", projectId }, author: { type: "user", userId: "u1" }, text: "프로젝트의 말", at }],
            planItems: {
                "p-team": plan("p-team", { kind: "team", teamId }),
                "p-project": plan("p-project", { kind: "project", projectId }, "m2"),
                "p-stray": plan("p-stray", { kind: "project", projectId }, "m1"),
            },
        }));

        const store = fileStore(dir);
        const tasks = await store.listTasks(tenantId, { projectId });

        // ⚠ 작업의 뿌리 메시지 칸(`threadId`)은 2026-12-09 에 걷어 옮긴 작업에도 남지 않는다
        expect(tasks.map((task) => [task.id, task.status, "threadId" in task])).toEqual([["p-project", "todo", false], ["p-stray", "todo", false]]);
        expect(await store.getTask(tenantId, "p-team")).toBeUndefined();
        await store.ensureTenant({ id: tenantId, name: "가" }, at);
        expect(Object.keys(JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")) as Record<string, unknown>).filter((key) => /team|template|planItems/i.test(key))).toEqual([]);
    });

    it("팀을 걷기 전(2026-11-20)에 쓴 DB 를 열면 걷은 팀 채널을 가리키는 세션(머리의 채널이 팀 · 뿌리가 팀 채널의 메시지)도 걷고, 프로젝트 채널의 세션은 그대로 읽는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "team-sessions-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ac";
        const teamId = "3f9a1c2b-0000-4000-8000-000000000011";
        const projectId = "3f9a1c2b-0000-4000-8000-000000000014";
        const at = "2026-11-05T00:01:00.000Z";
        const header = (channel?: string) => ({ kind: "header", version: 1, prompt: "정리해 줘", model: "m", recordedAt: at, sdkVersion: "0", ...(channel === undefined ? {} : { channel: { key: channel } }) });
        const session = (id: string, extra: Record<string, unknown>) => ({ id, tenantId, createdAt: at, updatedAt: at, pinned: false, archived: false, ...extra });

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {}, projects: {},
            sessions: {
                "s-team-channel": session("s-team-channel", { header: header(`team:${teamId}`) }),
                "s-team-thread": session("s-team-thread", { header: header(), threadId: "m1" }),
                "s-project-thread": session("s-project-thread", { header: header(), threadId: "m2" }),
                "s-project-channel": session("s-project-channel", { header: header(`project:${projectId}`) }),
            },
            channelMessages: [{ id: "m1", tenantId, channel: { kind: "team", teamId }, author: { type: "user", userId: "u1" }, text: "팀의 말", at }, { id: "m2", tenantId, channel: { kind: "project", projectId }, author: { type: "user", userId: "u1" }, text: "프로젝트의 말", at }],
        }));

        const store = fileStore(dir);

        expect(await store.getSession(tenantId, "s-team-channel")).toBeUndefined();
        expect(await store.getSession(tenantId, "s-team-thread")).toBeUndefined();
        // ⚠ 프로젝트 채널의 뿌리 아래 세션은 그 프로젝트를 받고 뿌리의 번호는 버린다(2026-12-09)
        expect(await store.getSession(tenantId, "s-project-thread")).toMatchObject({ projectId, title: "프로젝트의 말" });
        expect(await store.getSession(tenantId, "s-project-thread")).not.toHaveProperty("threadId");
        expect(await store.getSession(tenantId, "s-project-channel")).toBeDefined();
    });

    it("2026-11-18 전에 쓴 DB 의 에이전트 정의는 MCP 서버 · 스킬 · 도구 권한 칸을 버리고 읽힌다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "legacy-definition-"));
        const tenantId = "00000000-0000-4000-8000-0000000000af";
        const config = { name: "옛", model: { id: "claude-opus-5-5" }, hooks: [], tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true, permission_policy: { type: "auto" } } }, { type: "mcp_toolset", mcp_server_name: "linear" }], mcp_servers: [{ type: "url", name: "linear", url: "https://mcp.linear.app/mcp" }], skills: [{ type: "anthropic", skill_id: "pdf" }] };
        const agent = { id: "a", tenantId, version: 1, config, createdAt: "2026-11-04T00:00:00.000Z", updatedAt: "2026-11-04T00:00:00.000Z", archived: false, createdBy: "u1" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: { a: agent }, versions: { a: [{ agentId: "a", version: 1, config, createdAt: agent.createdAt }] }, instances: {}, memoryStores: {}, memories: {}, memoryLog: {} }));

        const expected = { name: "옛", model: { id: "claude-opus-5-5" }, hooks: [], tools: [{ type: "agent_toolset_20260401", default_config: { enabled: true } }] };

        expect((await fileStore(dir).getAgent(tenantId, "a"))?.config).toEqual(expected);
        expect((await fileStore(dir).getAgentVersion(tenantId, "a", 1))?.config).toEqual(expected);
    });

    it("API 키를 걷기 전(2026-11-18)에 쓴 DB 의 커넥터는 로그인으로 읽힌다: api_key 는 oauth 이고 oauth 의 apiKey 칸은 버린다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "connector-auth-"));
        const row = (id: string, auth: unknown): Record<string, unknown> => ({
            id, slug: id.slice("conn_".length), name: id, url: `https://${id.slice("conn_".length)}.example.com/mcp`, owner: { kind: "platform" }, auth, status: "verified",
            createdAt: "2026-11-05T00:01:00.000Z", updatedAt: "2026-11-05T00:01:00.000Z",
        });

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {},
            connectors: {
                conn_keyonly: row("conn_keyonly", { type: "api_key" }),
                conn_both: row("conn_both", { type: "oauth", clientId: "Iv1.abc", apiKey: true }),
                conn_open: row("conn_open", { type: "none" }),
            },
        }));

        const store = fileStore(dir);

        expect((await store.getConnector("conn_keyonly"))?.auth).toEqual({ type: "oauth" });
        expect((await store.getConnector("conn_both"))?.auth).toEqual({ type: "oauth", clientId: "Iv1.abc" });
        expect((await store.getConnector("conn_open"))?.auth).toEqual({ type: "none" });
    });

    it("API 키를 걷기 전(2026-11-18)에 쓴 DB 의 금고에서 옛 API 키를 봉인한 줄(token)은 열 때 걷히고, 다음 쓰기에서 파일에서도 사라진다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "retired-keys-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ae";
        const at = "2026-11-05T00:00:00.000Z";
        const line = (appId: string, kind?: string): Record<string, unknown> => ({ tenantId, appId, holder: "person:u1", ...(kind === undefined ? {} : { kind }), status: "connected", sealed: `v1.${appId}`, createdAt: at, updatedAt: at });

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: { [tenantId]: { id: tenantId, name: "가" } }, sessions: {}, agents: {}, versions: {}, instances: {}, memoryStores: {},
            appCredentials: { [`${tenantId}/linear/person:u1`]: line("linear", "token"), [`${tenantId}/notion/person:u1`]: line("notion") },
        }));

        const store = fileStore(dir);

        expect((await store.listAppCredentials(tenantId)).map((row) => row.appId)).toEqual(["notion"]);

        await store.saveAppCredential(tenantId, { appId: "cards", holder: "person:u1", status: "connected", sealed: "v1.cards", now: at });

        expect(readFileSync(join(dir, "ledger.json"), "utf8")).not.toContain("v1.linear");
    });

    it("8단계 전에 쓴 DB 의 고용한 에이전트는 활성이다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "upgrade-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ab";
        const instance = { id: "22222222-2222-4222-8222-222222222222", tenantId, agentId: "a", name: "지난 배포", home: "/homes/old", memoryStoreId: "m", hiredAt: "2026-11-04T00:00:00.000Z" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: { [instance.id]: instance }, memoryStores: {}, memories: {}, memoryLog: {} }));

        expect(await fileStore(dir).getAgentInstance(tenantId, instance.id)).toMatchObject({ name: "지난 배포", status: "active" });
    });

    it("표 이름을 바꾸기 전에 쓴 DB 의 `instances` 는 고용한 에이전트로 읽히고, 다음 저장부터 `agentInstances` 로만 적힌다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "agent-instances-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ae";
        const instance = { id: "33333333-3333-4333-8333-333333333333", tenantId, agentId: "a", name: "옛 이름의 배포", home: "/homes/old", memoryStoreId: "m", hiredAt: "2026-11-04T00:00:00.000Z", status: "active" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: { [instance.id]: instance }, memoryStores: {}, memories: {}, memoryLog: {} }));

        const store = fileStore(dir);

        expect(await store.getAgentInstance(tenantId, instance.id)).toMatchObject({ name: "옛 이름의 배포" });

        await store.updateAgentInstance(tenantId, instance.id, { status: "paused" }, "2026-11-18T00:00:00.000Z");

        const saved = JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")) as Record<string, unknown>;

        expect(Object.keys(saved)).not.toContain("instances");
        expect(saved.agentInstances).toMatchObject({ [instance.id]: { name: "옛 이름의 배포", status: "paused" } });
        expect(await fileStore(dir).getAgentInstance(tenantId, instance.id)).toMatchObject({ status: "paused" });
    });

    it("고용한 에이전트의 걷은 칸(schedule · hookTarget)과 걷은 표(hookSecrets · appSubscriptions)는 읽을 때 버리고, 다음 저장부터 적히지 않는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "gone-wake-"));
        const tenantId = "00000000-0000-4000-8000-0000000000af";
        const instance = { id: "44444444-4444-4444-8444-444444444444", tenantId, agentId: "a", name: "옛 실행하기", home: "/homes/old", memoryStoreId: "m", hiredAt: "2026-11-04T00:00:00.000Z", status: "active", schedule: { expression: "0 9 * * *", timezone: "Asia/Seoul" }, hookTarget: "latest_session" };
        const hookSecrets = { [instance.id]: { tenantId, secret: "whsec_old", createdAt: "2026-11-05T00:00:00.000Z" } };
        const appSubscriptions = { sub: { id: "sub", tenantId, appId: "todo", deploymentId: instance.id, eventNames: ["card.added"], secret: "whsec_sub", status: "active" } };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, agentInstances: { [instance.id]: instance }, hookSecrets, appSubscriptions, memoryStores: {}, memories: {}, memoryLog: {} }));

        const store = fileStore(dir);
        const read = await store.getAgentInstance(tenantId, instance.id);

        expect(read).toMatchObject({ name: "옛 실행하기", status: "active" });
        expect(Object.keys(read ?? {})).not.toContain("schedule");
        expect(Object.keys(read ?? {})).not.toContain("hookTarget");

        await store.updateAgentInstance(tenantId, instance.id, { status: "paused" }, "2026-11-18T00:00:00.000Z");

        const saved = JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")) as Record<string, Record<string, Record<string, unknown>>>;

        expect(Object.keys(saved)).not.toContain("hookSecrets");
        expect(Object.keys(saved)).not.toContain("appSubscriptions");
        expect(Object.keys(saved.agentInstances?.[instance.id] ?? {})).not.toContain("schedule");
        expect(Object.keys(saved.agentInstances?.[instance.id] ?? {})).not.toContain("hookTarget");
    });
    it("2026-11-19 전에 쓴 DB 의 실행 기록은 읽을 때 버리고, 다음 저장부터 적히지 않는다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "old-runs-"));
        const tenantId = "00000000-0000-4000-8000-0000000000b0";
        const instance = { id: "55555555-5555-4555-8555-555555555555", tenantId, agentId: "a", name: "옛 실행", home: "/homes/runs", memoryStoreId: "m", hiredAt: "2026-11-04T00:00:00.000Z", status: "active" };
        const base = { tenantId, deploymentId: instance.id, status: "succeeded", startedAt: "2026-11-05T00:00:00.000Z" };
        const source = { type: "app_schedule", appId: "sample-todo", appName: "할 일 카드", wakeId: "w1" };
        const runs = [
            { ...base, id: "r-manual", trigger: "manual" },
            { ...base, id: "r-schedule", trigger: "schedule", scheduledAt: "2026-11-05T00:00:00.000Z" },
            { ...base, id: "r-hook", trigger: "webhook", eventId: "msg_1" },
            { ...base, id: "r-app", trigger: "webhook", eventId: "app-schedule/w1", source },
        ];

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({ tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, agentInstances: { [instance.id]: instance }, runs, memoryStores: {}, memories: {}, memoryLog: {} }));

        const store = fileStore(dir);

        expect(await store.updateAgentInstance(tenantId, instance.id, { status: "paused" }, "2026-11-18T00:00:00.000Z")).toMatchObject({ status: "paused" });

        const saved = JSON.parse(readFileSync(join(dir, "ledger.json"), "utf8")) as Record<string, unknown>;

        expect(Object.keys(saved)).not.toContain("runs");
    });

    it("바이트 저장소 전에 쓴 DB 의 드라이브 파일과 버전은 옮기기 전의 글로 읽히고 경로마다 늘 같은 파일 번호를 받으며, 옮기면 다시 열어도 옮긴 자리로 읽힌다", async () =>
    {
        const dir = mkdtempSync(join(scratch, "drive-"));
        const tenantId = "00000000-0000-4000-8000-0000000000ad";
        const spaceId = "55555555-5555-4555-8555-555555555555";
        const author = { type: "user_actor", userId: "u" };
        const v1 = { id: "66666666-6666-4666-8666-666666666661", spaceId, path: "가이드.md", version: 1, operation: "created", content: "첫 버전", author, createdAt: "2026-11-05T00:01:00.000Z" };
        const v2 = { id: "66666666-6666-4666-8666-666666666662", spaceId, path: "가이드.md", version: 2, operation: "deleted", content: null, author, createdAt: "2026-11-05T00:02:00.000Z" };
        const v3 = { id: "66666666-6666-4666-8666-666666666663", spaceId, path: "가이드.md", version: 3, operation: "created", content: "다시 쓴 버전", author, createdAt: "2026-11-05T00:03:00.000Z" };
        const file = { spaceId, path: "가이드.md", content: "다시 쓴 버전", version: 3, size: 14, author, updatedAt: "2026-11-05T00:03:00.000Z" };
        const blob = { key: `drive/${tenantId}/${spaceId}/${"a".repeat(64)}/${v3.id}`, size: 14, sha256: "b".repeat(64), mediaType: "text/markdown" };

        writeFileSync(join(dir, "ledger.json"), JSON.stringify({
            tenants: {}, sessions: {}, projects: {}, agents: {}, versions: {}, instances: {}, memoryStores: {}, memories: {}, memoryLog: {},
            spaces: { [spaceId]: { id: spaceId, tenantId, scope: { kind: "org" }, createdAt: "2026-11-05T00:00:00.000Z" } },
            driveFiles: { [spaceId]: { "가이드.md": file } },
            driveLog: { [spaceId]: [v1, v2, v3] },
        }));

        expect(await fileStore(dir).readDriveFile(tenantId, spaceId, "가이드.md")).toMatchObject({ version: 3, size: 14, mediaType: "text/markdown", body: { kind: "inline", text: "다시 쓴 버전" } });
        expect((await fileStore(dir).driveFileVersions(tenantId, spaceId, "가이드.md")).map((version) => version.body)).toEqual([{ kind: "inline", text: "첫 버전" }, null, { kind: "inline", text: "다시 쓴 버전" }]);
        expect((await fileStore(dir).listInlineDriveVersions(tenantId, 10)).map((version) => version.id)).toEqual([v1.id, v3.id]);
        expect(new Set([(await fileStore(dir).readDriveFile(tenantId, spaceId, "가이드.md"))?.fileId, ...(await fileStore(dir).driveFileVersions(tenantId, spaceId, "가이드.md")).map((version) => version.fileId)]).size).toBe(1);
        expect(await fileStore(dir).moveDriveVersion(tenantId, spaceId, v3.id, blob)).toBe(true);
        expect(await fileStore(dir).readDriveFile(tenantId, spaceId, "가이드.md")).toMatchObject({ body: { kind: "stored", blob } });
        expect((await fileStore(dir).listInlineDriveVersions(tenantId, 10)).map((version) => version.id)).toEqual([v1.id]);
    });
});
