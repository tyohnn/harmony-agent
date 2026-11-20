import { randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { emptyLedger, memoryStore } from "@os-playground/agents";
import type { RecordingHeader, SessionEvent } from "@os-playground/session";

import { installApp, uninstallApp } from "./apps";
import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "./config";
import { createOrganization } from "./organizations";
import { forgetSessions } from "./sessions";
import { publicShare, publishShare, setSharePolicy, sharePolicy, unpublishShare } from "./widget-share-links";
import { myWidgetShare, revokeShare, sharedWidgets, shareWidget, widgetShare } from "./widget-shares";
import { projectInLedger } from "./testing/fixtures";

/**
 * 앱 화면의 공유(2026-11-10, 3a)와 공개 링크(3b). 세션은 턴을 실행하지 않고 DB 에 `app.widget` 이벤트를 바로 적어 세운다. 앱 서버는 이 테스트가 띄우는 작은 MCP 서버이고
 * 화면의 프레임을 몇 번 읽었는지 센다.
 */
const NOW = new Date("2026-11-10T09:00:00.000Z");
const JISU = { userId: "00000000-0000-4000-8000-0000000006a1", name: "김지수" };
const SEOYEON = { userId: "00000000-0000-4000-8000-0000000006a2", name: "이서연" };
const OUTSIDER = { userId: "00000000-0000-4000-8000-0000000006a3", name: "박민준" };
const RESULT = { structuredContent: { cards: [{ id: "milk", title: "우유 사기" }] } };

const env: KernelEnv = { ...kernelEnv({ PATH: process.env.PATH }, "/"), store: memoryStore(emptyLedger()) };

let server: HttpServer;
let reads = 0;
let jisu: KernelConfig;
let seoyeon: KernelConfig;
let outsider: KernelConfig;

const person = (tenantId: string, who: { readonly userId: string; readonly name: string }, role: "owner" | "member" = "member"): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId: who.userId, role, name: who.name }, env);

const header = (extra: Partial<RecordingHeader> = {}): RecordingHeader => ({ kind: "header", version: 1, prompt: "할 일 카드를 보여 줘", model: "m", recordedAt: NOW.toISOString(), sdkVersion: "0.0.0", mode: "replay", ...extra });

const widget: SessionEvent = { kind: "app.widget", appId: "share-todo", toolUseId: "toolu_board", tool: "list_cards", resourceUri: "ui://share-todo/board.html", flavor: "mcp-app", input: {}, result: RESULT };

/** 앱 화면 하나(toolu_board)가 선 세션 */
const sessionWithWidget = async (extra: { readonly openedBy?: string; readonly header?: Partial<RecordingHeader> } = {}): Promise<string> =>
{
    const id = randomUUID();

    await jisu.store.createSession({ id, tenantId: jisu.tenantId, header: header(extra.header), createdAt: NOW.toISOString(), ...(extra.openedBy === undefined ? {} : { openedBy: extra.openedBy }) });
    await jisu.store.appendEvent(id, { kind: "event", at: 1, event: widget }, NOW.toISOString());

    return id;
};

const setState = async (sessionId: string, at: number, state: unknown): Promise<void> =>
{
    await jisu.store.appendEvent(sessionId, { kind: "event", at, event: { kind: "app.state", toolUseId: "toolu_board", state } }, NOW.toISOString());
    forgetSessions();
};

beforeAll(async () =>
{
    server = createServer((request, response) =>
    {
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        const app = new Server({ name: "share-todo", version: "0" }, { capabilities: { tools: {}, resources: {} } });

        app.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: "list_cards", inputSchema: { type: "object" }, _meta: { ui: { resourceUri: "ui://share-todo/board.html" } } }] }));
        app.setRequestHandler(ListResourcesRequestSchema, async () => ({ resources: [{ uri: "ui://share-todo/board.html", name: "board", mimeType: "text/html;profile=mcp-app" }] }));
        app.setRequestHandler(ReadResourceRequestSchema, async (read) =>
        {
            reads += 1;

            return { contents: [{ uri: read.params.uri, mimeType: "text/html;profile=mcp-app", text: "<html>보드</html>" }] };
        });
        response.on("close", () => void transport.close());
        void app.connect(transport).then(() => transport.handleRequest(request, response));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

    const created = await createOrganization(env, JISU, "플레이그라운드", NOW);
    const tenantId = created.kind === "created" ? created.tenant.id : "";
    const other = await createOrganization(env, OUTSIDER, "이웃", NOW);

    jisu = person(tenantId, JISU, "owner");
    seoyeon = person(tenantId, SEOYEON);
    outsider = person(other.kind === "created" ? other.tenant.id : "", OUTSIDER, "owner");
    await env.store.ensureMember(tenantId, { userId: SEOYEON.userId, role: "member", name: SEOYEON.name }, NOW.toISOString());
    // ⚠ 앱은 사람마다 추가한다(2026-11-18). 사람이 연 세션이 아니면 공유하는 사람이 실행 주체라 둘 다 추가한다
    expect((await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, jisu, NOW)).ok).toBe(true);
    expect((await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, seoyeon, NOW)).ok).toBe(true);
});

afterAll(async () =>
{
    forgetSessions();
    await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("앱 화면 공유", () =>
{
    it("세션을 볼 수 있는 사람은 그 세션의 화면을 조직에 공유하고, 같은 조직의 다른 사람은 그 세션을 볼 수 없어도 공유한 화면을 본다", async () =>
    {
        const dm = await sessionWithWidget({ openedBy: JISU.userId, header: { dm: true } });
        const shared = await shareWidget(dm, "toolu_board", { confirm: true }, jisu, NOW);
        const shareId = shared.ok ? shared.value.id : "";

        expect(shared).toMatchObject({ ok: true, value: { createdBy: JISU.userId, createdByName: "김지수", snapshot: { appName: "할 일 카드", result: RESULT, resource: { html: "<html>보드</html>" } } } });
        expect(await shareWidget(dm, "toolu_board", { confirm: true }, seoyeon)).toEqual({ ok: false, reason: "missing" });
        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { id: shareId, snapshot: { tool: "list_cards", result: RESULT } } });
        expect(await myWidgetShare(dm, "toolu_board", jisu)).toMatchObject({ id: shareId });
    });

    it("볼 수 없는 세션(남의 DM · 비공개 채널 · 다른 조직)의 화면은 공유하지 못한다. 404 다", async () =>
    {
        const dm = await sessionWithWidget({ openedBy: JISU.userId, header: { dm: true } });
        const secret = await projectInLedger("인수 준비", jisu, { now: NOW, visibility: "private" });
        const hidden = await sessionWithWidget({ header: { channel: { key: `project:${secret?.id ?? ""}` } } });

        for (const sessionId of [dm, hidden])
        {
            expect(await shareWidget(sessionId, "toolu_board", { confirm: true }, seoyeon)).toEqual({ ok: false, reason: "missing" });
            expect(await shareWidget(sessionId, "toolu_board", { confirm: true }, outsider)).toEqual({ ok: false, reason: "missing" });
        }

        expect(await shareWidget(dm, "toolu_list", { confirm: true }, jisu)).toEqual({ ok: false, reason: "missing" });
    });

    it("다른 조직의 사람에게 공유는 404 다. 거부와 부재를 구분하지 않는다", async () =>
    {
        const shared = await shareWidget(await sessionWithWidget(), "toolu_board", { confirm: false }, jisu, NOW);
        const shareId = shared.ok ? shared.value.id : "";

        expect(await widgetShare(shareId, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await revokeShare(shareId, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await widgetShare(randomUUID(), jisu)).toEqual({ ok: false, reason: "missing" });
    });

    it("DM · 비공개 채널의 화면을 확인 없이 공유하면 needs-confirm 으로 거절하고, 확인하면 공유한다. 공개 채널과 고용한 에이전트의 조직 세션은 확인 없이 공유한다", async () =>
    {
        const dm = await sessionWithWidget({ openedBy: JISU.userId, header: { dm: true } });
        const secret = await projectInLedger("비공개 의논", jisu, { now: NOW, visibility: "private" });
        const open = await projectInLedger("공개 의논", jisu, { now: NOW, visibility: "public" });
        const hidden = await sessionWithWidget({ header: { channel: { key: `project:${secret?.id ?? ""}` } } });
        const shown = await sessionWithWidget({ header: { channel: { key: `project:${open?.id ?? ""}` } } });

        for (const sessionId of [dm, hidden])
        {
            expect(await shareWidget(sessionId, "toolu_board", { confirm: false }, jisu)).toEqual({ ok: false, reason: "needs-confirm" });
            expect(await shareWidget(sessionId, "toolu_board", { confirm: true }, jisu)).toMatchObject({ ok: true });
        }

        expect(await shareWidget(shown, "toolu_board", { confirm: false }, jisu)).toMatchObject({ ok: true });
        expect(await shareWidget(await sessionWithWidget(), "toolu_board", { confirm: false }, seoyeon)).toMatchObject({ ok: true });
    });

    it("공유한 뒤 세션이 이어지거나 삭제돼도 공유한 화면은 그때의 결과와 상태 그대로다", async () =>
    {
        const sessionId = await sessionWithWidget();

        await setState(sessionId, 2, { selected: "milk" });

        const shared = await shareWidget(sessionId, "toolu_board", { confirm: false }, jisu, NOW);
        const shareId = shared.ok ? shared.value.id : "";

        await setState(sessionId, 3, { selected: "bread" });
        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { snapshot: { state: { selected: "milk" } } } });

        await jisu.store.deleteSession(jisu.tenantId, sessionId);
        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { snapshot: { state: { selected: "milk" }, result: RESULT } } });
    });

    it("같은 사람이 같은 화면을 다시 공유하면 링크는 그대로이고 복사본만 지금 모습으로 바뀐다", async () =>
    {
        const sessionId = await sessionWithWidget();

        await setState(sessionId, 2, { selected: "milk" });

        const first = await shareWidget(sessionId, "toolu_board", { confirm: false }, jisu, NOW);

        await setState(sessionId, 3, { selected: "bread" });

        const again = await shareWidget(sessionId, "toolu_board", { confirm: false }, jisu, new Date(NOW.getTime() + 60_000));
        const other = await shareWidget(sessionId, "toolu_board", { confirm: false }, seoyeon, NOW);

        expect(again).toMatchObject({ ok: true, value: { id: first.ok ? first.value.id : "-", snapshot: { state: { selected: "bread" } } } });
        expect(other.ok && first.ok && other.value.id !== first.value.id).toBe(true);
    });

    it("공유를 만든 사람이나 조직 소유자가 끝내면 그 뒤로 404 다. 다른 구성원은 끝내지 못한다(forbidden)", async () =>
    {
        const sessionId = await sessionWithWidget();
        const mine = await shareWidget(sessionId, "toolu_board", { confirm: false }, jisu, NOW);
        const theirs = await shareWidget(sessionId, "toolu_board", { confirm: false }, seoyeon, NOW);
        const mineId = mine.ok ? mine.value.id : "";
        const theirsId = theirs.ok ? theirs.value.id : "";

        expect(await revokeShare(mineId, seoyeon)).toEqual({ ok: false, reason: "forbidden" });
        expect(await revokeShare(mineId, jisu)).toEqual({ ok: true, value: true });
        expect(await widgetShare(mineId, seoyeon)).toEqual({ ok: false, reason: "missing" });
        expect(await revokeShare(theirsId, jisu)).toEqual({ ok: true, value: true });
        expect(await widgetShare(theirsId, seoyeon)).toEqual({ ok: false, reason: "missing" });
    });

    it("공유를 만든 사람이 조직에서 빠지면 그 공유는 404 다 — 공유는 만든 사람이 조직에 있는 동안만 산다", async () =>
    {
        const leaver = { userId: "00000000-0000-4000-8000-0000000006a4", name: "최하늘" };

        await env.store.ensureMember(jisu.tenantId, { userId: leaver.userId, role: "member", name: leaver.name }, NOW.toISOString());
        await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, person(jisu.tenantId, leaver), NOW);

        const shared = await shareWidget(await sessionWithWidget(), "toolu_board", { confirm: false }, person(jisu.tenantId, leaver), NOW);
        const shareId = shared.ok ? shared.value.id : "";

        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { createdByName: "최하늘" } });
        await env.store.removeMember(jisu.tenantId, leaver.userId, NOW.toISOString());
        expect(await widgetShare(shareId, seoyeon)).toEqual({ ok: false, reason: "missing" });
    });

    it("공유한 화면을 열 때 앱 서버를 호출하지 않는다 — 보기만 하는 화면이고 공유를 연 사람의 자격으로 앱 서버를 호출하지 않는다. 앱을 삭제해도 공유는 열린다", async () =>
    {
        const shared = await shareWidget(await sessionWithWidget(), "toolu_board", { confirm: false }, jisu, NOW);
        const shareId = shared.ok ? shared.value.id : "";
        const before = reads;

        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true });
        expect(reads).toBe(before);

        await uninstallApp("share-todo", jisu);
        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { snapshot: { appName: "할 일 카드", resource: { html: "<html>보드</html>" } } } });
        expect(reads).toBe(before);
        expect(await shareWidget(await sessionWithWidget(), "toolu_board", { confirm: false }, jisu)).toEqual({ ok: false, reason: "unavailable" });
    });
});

describe("앱 화면 공유의 공개 링크", () =>
{
    beforeAll(async () =>
    {
        expect((await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, jisu, NOW)).ok).toBe(true);
        expect((await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, seoyeon, NOW)).ok).toBe(true);
    });

    const sharedBy = async (who: KernelConfig, extra: Parameters<typeof sessionWithWidget>[0] = {}): Promise<string> =>
    {
        const shared = await shareWidget(await sessionWithWidget(extra), "toolu_board", { confirm: true }, who, NOW);

        return shared.ok ? shared.value.id : "";
    };

    const tokenOf = async (shareId: string, who: KernelConfig = jisu): Promise<string> =>
    {
        const published = await publishShare(shareId, { confirm: true }, who, NOW);

        return published.ok ? published.value.token : "";
    };

    it("공유를 공개하면 키를 한 번 돌려주고, 그 키로 로그인 없이 복사본을 연다 — 앱 서버를 호출하지 않고, 공유 번호 · 만든 사람 · 세션은 싣지 않는다", async () =>
    {
        const shareId = await sharedBy(jisu);
        const published = await publishShare(shareId, { confirm: false }, jisu, NOW);
        const token = published.ok ? published.value.token : "";
        const before = reads;
        const opened = await publicShare(token, env.store);

        expect(published).toMatchObject({ ok: true, value: { share: { id: shareId, publicSince: NOW.toISOString() } } });
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(opened).toEqual({ ok: true, value: { appName: "할 일 카드", sharedAt: NOW.toISOString(), snapshot: expect.objectContaining({ result: RESULT }) } });
        expect(JSON.stringify(opened)).not.toContain(shareId);
        expect(JSON.stringify(opened)).not.toContain(JISU.userId);
        expect(reads).toBe(before);
        expect(await widgetShare(shareId, seoyeon)).toMatchObject({ ok: true, value: { publicSince: NOW.toISOString() } });
    });

    it("공개를 끄면 그 키는 404 이고, 다시 켜면 새 키다 — 옛 링크는 살아나지 않는다", async () =>
    {
        const shareId = await sharedBy(jisu);
        const first = await tokenOf(shareId);

        expect(await unpublishShare(shareId, jisu)).toMatchObject({ ok: true, value: { id: shareId } });
        expect(await publicShare(first, env.store)).toEqual({ ok: false, reason: "missing" });

        const second = await tokenOf(shareId);

        expect(second).not.toBe(first);
        expect(await publicShare(first, env.store)).toEqual({ ok: false, reason: "missing" });
        expect(await publicShare(second, env.store)).toMatchObject({ ok: true });
    });

    it("공유를 끝내면 공개 링크도 404 다", async () =>
    {
        const shareId = await sharedBy(jisu);
        const token = await tokenOf(shareId);

        await revokeShare(shareId, jisu);

        expect(await publicShare(token, env.store)).toEqual({ ok: false, reason: "missing" });
    });

    it("만든 사람이 조직에서 빠지면 공개 링크도 404 다 — 조직 안 공유와 같은 수명이다", async () =>
    {
        const leaver = { userId: "00000000-0000-4000-8000-0000000006a5", name: "정하람" };

        await env.store.ensureMember(jisu.tenantId, { userId: leaver.userId, role: "member", name: leaver.name }, NOW.toISOString());
        await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, person(jisu.tenantId, leaver), NOW);

        const who = person(jisu.tenantId, leaver);
        const token = await tokenOf(await sharedBy(who), who);

        expect(await publicShare(token, env.store)).toMatchObject({ ok: true });
        await env.store.removeMember(jisu.tenantId, leaver.userId, NOW.toISOString());
        expect(await publicShare(token, env.store)).toEqual({ ok: false, reason: "missing" });
    });

    it("다른 구성원은 공개를 켜거나 끄지 못하고(forbidden), 다른 조직의 사람에게는 404 다. 조직 소유자는 남의 공유도 끈다", async () =>
    {
        const shareId = await sharedBy(seoyeon);

        expect(await publishShare(shareId, { confirm: true }, person(jisu.tenantId, JISU), NOW)).toEqual({ ok: false, reason: "forbidden" });
        expect(await publishShare(shareId, { confirm: true }, outsider, NOW)).toEqual({ ok: false, reason: "missing" });

        const token = await tokenOf(shareId, seoyeon);

        expect(await unpublishShare(shareId, person(jisu.tenantId, JISU))).toEqual({ ok: false, reason: "forbidden" });
        expect(await unpublishShare(shareId, outsider)).toEqual({ ok: false, reason: "missing" });
        expect(await unpublishShare(shareId, jisu)).toMatchObject({ ok: true });
        expect(await publicShare(token, env.store)).toEqual({ ok: false, reason: "missing" });
    });

    it("DM · 비공개 채널의 화면은 공개할 때도 확인이 필요하다. 공개 채널과 고용한 에이전트의 조직 세션은 확인 없이 공개한다", async () =>
    {
        const secret = await projectInLedger("공개 전 비공개", jisu, { now: NOW, visibility: "private" });
        const open = await projectInLedger("공개 전 공개", jisu, { now: NOW, visibility: "public" });
        const dm = await sharedBy(jisu, { openedBy: JISU.userId, header: { dm: true } });
        const hidden = await sharedBy(jisu, { header: { channel: { key: `project:${secret?.id ?? ""}` } } });

        for (const shareId of [dm, hidden])
        {
            expect(await publishShare(shareId, { confirm: false }, jisu, NOW)).toEqual({ ok: false, reason: "needs-confirm" });
            expect(await publishShare(shareId, { confirm: true }, jisu, NOW)).toMatchObject({ ok: true });
        }

        expect(await publishShare(await sharedBy(jisu, { header: { channel: { key: `project:${open?.id ?? ""}` } } }), { confirm: false }, jisu, NOW)).toMatchObject({ ok: true });
        expect(await publishShare(await sharedBy(jisu), { confirm: false }, jisu, NOW)).toMatchObject({ ok: true });
    });

    it("틀린 키와 모양이 틀린 키는 404 이고, 어느 조직의 공유인지 말하지 않는다", async () =>
    {
        const token = await tokenOf(await sharedBy(jisu));

        for (const wrong of ["", "짧다", `${token}x`, token.replace(/^./, (first) => (first === "A" ? "B" : "A")), "../../etc/passwd"])
        {
            expect(await publicShare(wrong, env.store)).toEqual({ ok: false, reason: "missing" });
        }
    });

    describe("공개 링크의 조직 설정", () =>
    {
        const allow = async (): Promise<void> =>
        {
            expect(await setSharePolicy({ publicLinks: true }, jisu, NOW)).toMatchObject({ ok: true });
        };

        it("정한 적이 없으면 공개 링크를 허용하고, 구성원 누구나 읽되 바꿀 수 있는 것은 소유자뿐이다", async () =>
        {
            expect(await sharePolicy(jisu)).toEqual({ ok: true, value: { publicLinks: true, canChange: true } });
            expect(await sharePolicy(seoyeon)).toEqual({ ok: true, value: { publicLinks: true, canChange: false } });
            expect(await setSharePolicy({ publicLinks: false }, seoyeon, NOW)).toEqual({ ok: false, reason: "forbidden" });
            expect(await sharePolicy(jisu)).toMatchObject({ ok: true, value: { publicLinks: true } });
        });

        it("소유자가 막으면 그 조직의 공개 링크가 그 자리에서 404 이고, 소유자를 포함해 누구도 켜지 못한다(public-links-off)", async () =>
        {
            const mine = await sharedBy(jisu);
            const theirs = await sharedBy(seoyeon);
            const tokens = [await tokenOf(mine), await tokenOf(theirs, seoyeon)];

            expect(await setSharePolicy({ publicLinks: false }, jisu, NOW)).toEqual({ ok: true, value: { publicLinks: false, canChange: true } });

            for (const token of tokens)
            {
                expect(await publicShare(token, env.store)).toEqual({ ok: false, reason: "missing" });
            }

            expect(await publishShare(mine, { confirm: true }, jisu, NOW)).toEqual({ ok: false, reason: "public-links-off" });
            expect(await publishShare(theirs, { confirm: true }, seoyeon, NOW)).toEqual({ ok: false, reason: "public-links-off" });
            expect(await widgetShare(mine, jisu)).toMatchObject({ ok: true });
            expect(await widgetShare(mine, jisu)).not.toMatchObject({ value: { publicSince: expect.any(String) } });
            await allow();
        });

        it("다시 허용해도 옛 링크는 살아나지 않고, 새로 켠 링크만 열린다", async () =>
        {
            const shareId = await sharedBy(jisu);
            const old = await tokenOf(shareId);

            await setSharePolicy({ publicLinks: false }, jisu, NOW);
            await allow();

            expect(await publicShare(old, env.store)).toEqual({ ok: false, reason: "missing" });

            const fresh = await tokenOf(shareId);

            expect(await publicShare(fresh, env.store)).toMatchObject({ ok: true });
        });

        it("다른 조직의 사람은 이 조직의 설정을 읽지도 바꾸지도 못하고, 한 조직이 막아도 다른 조직의 설정은 그대로다", async () =>
        {
            await setSharePolicy({ publicLinks: false }, jisu, NOW);

            expect(await sharePolicy(outsider)).toMatchObject({ ok: true, value: { publicLinks: true } });
            expect(await sharePolicy(jisu)).toMatchObject({ ok: true, value: { publicLinks: false } });
            await allow();
        });
    });
});

describe("조직의 공유 목록", () =>
{
    const shareIn = async (who: KernelConfig, extra: Parameters<typeof sessionWithWidget>[0] = {}): Promise<{ readonly sessionId: string; readonly shareId: string }> =>
    {
        const sessionId = await sessionWithWidget(extra);
        const shared = await shareWidget(sessionId, "toolu_board", { confirm: true }, who, NOW);

        return { sessionId, shareId: shared.ok ? shared.value.id : "" };
    };

    it("조직의 구성원은 누구나 공유 목록을 보고, 줄마다 앱 이름 · 만든 사람 · 고친 때 · 공개 링크가 켜졌는지가 선다 — 공유는 같은 조직 누구나 링크로 보므로 목록도 같다", async () =>
    {
        const { shareId } = await shareIn(jisu);

        await publishShare(shareId, { confirm: true }, jisu, NOW);

        const listed = (await sharedWidgets(seoyeon)).find((row) => row.id === shareId);

        expect(listed).toMatchObject({ id: shareId, appName: "할 일 카드", createdByName: "김지수", updatedAt: NOW.toISOString(), public: true });
    });

    it("끝내기 · 공개 끄기를 할 수 있는지(canManage)는 만든 사람과 조직 소유자에게만 참이다", async () =>
    {
        const { shareId } = await shareIn(seoyeon);
        const rowOf = async (who: KernelConfig) => (await sharedWidgets(who)).find((row) => row.id === shareId);

        expect(await rowOf(seoyeon)).toMatchObject({ canManage: true });
        expect(await rowOf(jisu)).toMatchObject({ canManage: true });
        expect(await rowOf(person(jisu.tenantId, JISU))).toMatchObject({ canManage: false });
    });

    it("남의 DM · 들어가지 않은 비공개 채널의 공유는 목록에 서지 않고, 원래 대화의 번호는 그 세션을 볼 수 있는 사람에게만 싣는다. 세션을 삭제한 공유는 서되 번호가 없다 — 목록이 링크를 모르는 사람에게 숨은 대화의 화면을 드러내지 않는다", async () =>
    {
        const secret = await projectInLedger("목록 비공개", jisu, { now: NOW, visibility: "private" });
        const dm = await shareIn(jisu, { openedBy: JISU.userId, header: { dm: true } });
        const hidden = await shareIn(jisu, { header: { channel: { key: `project:${secret?.id ?? ""}` } } });
        const open = await shareIn(jisu);
        const gone = await shareIn(jisu);

        await jisu.store.deleteSession(jisu.tenantId, gone.sessionId);
        forgetSessions();

        const mine = await sharedWidgets(jisu);
        const theirs = await sharedWidgets(seoyeon);
        const row = (rows: Awaited<ReturnType<typeof sharedWidgets>>, id: string) => rows.find((each) => each.id === id);

        expect(row(mine, dm.shareId)).toMatchObject({ sessionId: dm.sessionId });
        expect(row(mine, hidden.shareId)).toMatchObject({ sessionId: hidden.sessionId });
        expect(row(theirs, dm.shareId)).toBeUndefined();
        expect(row(theirs, hidden.shareId)).toBeUndefined();
        expect(await widgetShare(dm.shareId, seoyeon)).toMatchObject({ ok: true });
        expect(row(theirs, gone.shareId)).toMatchObject({ id: gone.shareId });
        expect(row(theirs, gone.shareId)).not.toHaveProperty("sessionId");
        expect(row(theirs, open.shareId)).toMatchObject({ sessionId: open.sessionId });
        expect(row(mine, gone.shareId)).not.toHaveProperty("sessionId");
        expect(JSON.stringify(theirs)).not.toContain(dm.sessionId);
    });

    it("만든 사람이 조직에서 빠진 공유는 목록에서 빠진다 — 링크와 같은 수명이다", async () =>
    {
        const leaver = { userId: "00000000-0000-4000-8000-0000000006a6", name: "윤가을" };

        await env.store.ensureMember(jisu.tenantId, { userId: leaver.userId, role: "member", name: leaver.name }, NOW.toISOString());
        await installApp({ id: "share-todo", name: "할 일 카드", server: { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }, permissions: [] }, person(jisu.tenantId, leaver), NOW);

        const { shareId } = await shareIn(person(jisu.tenantId, leaver));

        expect((await sharedWidgets(seoyeon)).map((row) => row.id)).toContain(shareId);
        await env.store.removeMember(jisu.tenantId, leaver.userId, NOW.toISOString());
        expect((await sharedWidgets(seoyeon)).map((row) => row.id)).not.toContain(shareId);
    });

    it("다른 조직의 사람에게는 그 조직의 공유가 보이지 않는다", async () =>
    {
        const { shareId } = await shareIn(jisu);

        expect((await sharedWidgets(outsider)).map((row) => row.id)).not.toContain(shareId);
    });
});
