import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { memoryStore, type SpaceScope } from "@os-playground/agents";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { finishAppConnect, startAppConnect } from "./app-auth/connect";
import { installWithConsent, setAppGrant } from "./app-consent";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { openDriveLink } from "./drive-links";
import { driveRead } from "./system-tools/drive";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";

/**
 * 드라이브의 링크를 앱의 화면으로 연다(2026-11-06). 시험 앱 서버 하나가 `open_page`(화면 틀이 있는 도구)를 낸다. 같은 서버를 번호만 다르게 여러 앱으로
 * 설치해 「열 수 있는 앱이 여럿」을 세운다.
 *
 * 앱: 문서 갑 · 문서 을(둘 다 `https://*.docs.example/*` 를 열고 「드라이브 링크 열기」에 동의함) · 조용한 앱(같은 패턴이지만 동의하지 않음) · 혼자 앱(`https://solo.example/*`).
 */
const TEST_KEY = Buffer.alloc(32, 9).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
const org: SpaceScope = { kind: "org" };
let root = "";
let config: KernelConfig;
let server: HttpServer;
let base = "";
const calls: Array<{ readonly name: string; readonly args: unknown }> = [];

const mcp = (): Server =>
{
    const app = new Server({ name: "docs-app", version: "0" }, { capabilities: { tools: {} } });

    app.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            { name: "open_page", inputSchema: { type: "object", properties: { url: { type: "string" } } }, annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: "ui://docs/page.html" } } },
            { name: "save_page", inputSchema: { type: "object", properties: { url: { type: "string" } } }, annotations: { readOnlyHint: false }, _meta: { ui: { resourceUri: "ui://docs/page.html" } } },
            { name: "plain", inputSchema: { type: "object" } },
        ],
    }));
    app.setRequestHandler(CallToolRequestSchema, async (request) =>
    {
        calls.push({ name: request.params.name, args: request.params.arguments });

        return { content: [{ type: "text", text: "열었어요" }], structuredContent: { opened: request.params.arguments?.url } };
    });

    return app;
};

const bodyOf = async (request: IncomingMessage): Promise<unknown> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return chunks.length === 0 ? undefined : JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const app = (id: string, name: string, urls: ReadonlyArray<string>, tool = "open_page") => ({ id, name, server: { url: `${base}/mcp` }, permissions: ["drive.open"], opens: [{ urls, tool }] });

/** 공용 공간에 링크 파일 하나를 쓰고 그 경로를 돌려준다 */
const saveLink = async (name: string, url: string): Promise<string> =>
{
    const path = `링크/${name}.link`;

    await writeDriveFile(org, { path, content: JSON.stringify({ url }) }, { type: "user_actor", userId: LOCAL_USER.id }, config);

    return path;
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-drive-links-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    await ensureTenant(config);

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
            const each = mcp();

            response.on("close", () =>
            {
                void transport.close();
                void each.close();
            });
            await each.connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    await installWithConsent(app("docs-a", "문서 갑", ["https://*.docs.example/*"]), ["drive.open"], config);
    await installWithConsent(app("docs-b", "문서 을", ["https://*.docs.example/*"]), ["drive.open"], config);
    await installWithConsent(app("quiet", "조용한 앱", ["https://*.docs.example/*"]), [], config);
    await installWithConsent(app("solo", "혼자 앱", ["https://solo.example/*"]), ["drive.open"], config);
    await installWithConsent(app("no-view", "화면 없는 앱", ["https://plain.example/*"], "plain"), ["drive.open"], config);
});

afterAll(async () =>
{
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_VAULT_KEY", saved.key], ["OS_PUBLIC_URL", saved.publicUrl]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

describe("드라이브의 링크 열기", () =>
{
    it("열 수 있는 앱이 없는 링크는 앱 서버도 바깥 주소도 부르지 않고 링크만 돌려준다(창이 패널과 새 탭으로 연다)", async () =>
    {
        const path = await saveLink("바깥", "https://elsewhere.example/a");
        const before = calls.length;

        expect(await openDriveLink(org, path, {}, config)).toEqual({ kind: "none", link: { url: "https://elsewhere.example/a" } });
        expect(calls.length).toBe(before);
    });

    it("열 수 있는 앱이 하나여도 처음에는 고르게 하고(보안 리뷰 2026-11-06), 고르면 그 앱의 도구를 { url } 로 불러 화면의 틀 · 넣은 값 · 답을 돌려준다", async () =>
    {
        const path = await saveLink("혼자", "https://solo.example/board");
        const before = calls.length;

        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose", openers: [{ appId: "solo" }] });
        expect(calls.length).toBe(before);

        const opened = await openDriveLink(org, path, { appId: "solo" }, config);

        expect(opened).toMatchObject({
            kind: "opened",
            opener: { appId: "solo", name: "혼자 앱", tool: "open_page" },
            remembered: false,
            widget: { appId: "solo", tool: "open_page", resourceUri: "ui://docs/page.html", flavor: "mcp-app", input: { url: "https://solo.example/board" }, result: { structuredContent: { opened: "https://solo.example/board" } } },
        });
        expect(calls.at(-1)).toEqual({ name: "open_page", args: { url: "https://solo.example/board" } });
    });

    it("열 수 있는 앱이 여럿이면 처음에는 「드라이브 링크 열기」를 가진 앱만 세워 고르게 하고, 「항상 이 앱으로 열기」로 고르면 다음부터 고르지 않고 그 앱으로 연다", async () =>
    {
        const path = await saveLink("문서", "https://team.docs.example/plan");

        expect(await openDriveLink(org, path, {}, config)).toEqual({
            kind: "choose",
            link: { url: "https://team.docs.example/plan" },
            openers: [{ appId: "docs-a", name: "문서 갑", tool: "open_page" }, { appId: "docs-b", name: "문서 을", tool: "open_page" }],
        });
        expect(await openDriveLink(org, path, { appId: "docs-b", remember: true }, config)).toMatchObject({ kind: "opened", opener: { appId: "docs-b" }, remembered: true });
        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "opened", opener: { appId: "docs-b" }, remembered: true });
        expect(await openDriveLink(org, await saveLink("같은 호스트", "https://team.docs.example/other"), {}, config)).toMatchObject({ kind: "opened", opener: { appId: "docs-b" } });
    });

    it("기억은 사람마다라, 같은 링크라도 다른 사람에게는 고르게 한다", async () =>
    {
        const path = await saveLink("동료도", "https://team.docs.example/plan");
        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        expect(await openDriveLink(org, path, {}, colleague)).toMatchObject({ kind: "choose" });
    });

    it("「다른 앱으로 열기」는 기억을 지우고 다시 고르게 하며, 고르기만 하고 기억하지 않으면 다음에도 고르게 한다", async () =>
    {
        const path = await saveLink("다시 고르기", "https://wiki.docs.example/a");

        await openDriveLink(org, path, { appId: "docs-a", remember: true }, config);

        expect(await openDriveLink(org, path, { ask: true }, config)).toMatchObject({ kind: "choose" });
        expect(await openDriveLink(org, path, { appId: "docs-b" }, config)).toMatchObject({ kind: "opened", opener: { appId: "docs-b" }, remembered: false });
        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose" });
    });

    it("기억한 앱의 「드라이브 링크 열기」 동의를 거두면 다음 열기부터 그 앱은 빠지고, 남은 앱이 하나여도 다시 고르게 한다", async () =>
    {
        const path = await saveLink("거두기", "https://notes.docs.example/a");

        await openDriveLink(org, path, { appId: "docs-b", remember: true }, config);
        await setAppGrant("docs-b", [], config);

        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose", openers: [{ appId: "docs-a" }] });
        expect(await openDriveLink(org, path, { appId: "docs-b" }, config)).toMatchObject({ kind: "choose", openers: [{ appId: "docs-a" }] });

        await setAppGrant("docs-b", ["drive.open"], config);
    });

    it("링크를 여는 도구가 읽기 전용(readOnlyHint)이 아니면 부르지 않고 열지 못했다고 답한다(보안 리뷰 2026-11-06)", async () =>
    {
        await installWithConsent(app("writer", "쓰는 앱", ["https://writer.example/*"], "save_page"), ["drive.open"], config);

        const before = calls.length;

        expect(await openDriveLink(org, await saveLink("쓰는 링크", "https://writer.example/x"), { appId: "writer" }, config)).toMatchObject({ kind: "failed", reason: "not-read-only" });
        expect(calls.length).toBe(before);
    });

    it("고른 도구에 화면이 없으면 열지 못했다고 답한다", async () =>
    {
        expect(await openDriveLink(org, await saveLink("화면 없음", "https://plain.example/x"), { appId: "no-view" }, config)).toMatchObject({ kind: "failed", reason: "no-widget" });
    });

    it("없거나 읽지 못하는 파일은 없는 것으로, 링크가 아닌 파일은 링크가 아니라고 답한다", async () =>
    {
        await writeDriveFile(org, { path: "메모.md", content: '{"url":"https://solo.example/"}' }, { type: "user_actor", userId: LOCAL_USER.id }, config);

        expect(await openDriveLink(org, "없는.link", {}, config)).toEqual({ kind: "missing" });
        expect(await openDriveLink(org, "메모.md", {}, config)).toEqual({ kind: "invalid", reason: "링크 파일이 아니에요." });
    });

    it("에이전트가 drive.read 로 링크 파일을 읽으면 주소와, 그 주소를 열 수 있는 앱과 모델이 부를 도구 이름을 함께 받는다", async () =>
    {
        const path = await saveLink("에이전트", "https://solo.example/cards");
        const instanceId = await hireInLedger(config, "정리 담당");
        const sessionId = await sessionInLedger(config, instanceId);
        const read = await driveRead.call({ space: "org", path }, { sessionId, instanceId }, config);

        expect(read).toMatchObject({
            ok: true,
            data: { link: { url: "https://solo.example/cards" }, openers: [{ app: "solo", name: "혼자 앱", tool: "mcp__solo__open_page" }] },
        });
    });
});

describe("여는 사람의 자격", () =>
{
    let secure: OAuthApp;

    beforeAll(async () =>
    {
        secure = await startOAuthApp();
        await installWithConsent({ id: "secure-docs", name: "지켜지는 문서", server: { url: secure.url }, permissions: ["drive.open"], opens: [{ urls: ["https://secure.example/*"], tool: "list_cards" }] }, ["drive.open"], config);
    });

    afterAll(async () =>
    {
        await secure.close();
    });

    const connect = async (holder: string): Promise<void> =>
    {
        const started = await startAppConnect("secure-docs", { holder }, config);
        const location = started.ok ? ((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "") : "";

        await finishAppConnect("secure-docs", Object.fromEntries(new URL(location).searchParams), config);
    };

    it("지켜지는 앱은 여는 사람이 맺은 연결로만 열고, 그 사람이 연결하지 않았으면 조직 공개 연결이 있어도 연결부터 하라고 답한다", async () =>
    {
        const path = await saveLink("지켜짐", "https://secure.example/a");

        await connect("org");

        expect(await openDriveLink(org, path, { appId: "secure-docs" }, config)).toMatchObject({ kind: "connect", opener: { appId: "secure-docs" } });

        await connect(`person:${LOCAL_USER.id}`);

        const opened = await openDriveLink(org, path, { appId: "secure-docs" }, config);

        // ⚠ 시험 서버의 도구에는 화면이 없다. 연결부터 하라는 답이 아니면 그 사람의 토큰으로 도구 목록을 읽은 것이다
        expect(opened).toMatchObject({ kind: "failed", reason: "no-widget" });
        expect(secure.records.mcp.at(-1)?.authorization).toMatch(/^Bearer /);
    });
});
