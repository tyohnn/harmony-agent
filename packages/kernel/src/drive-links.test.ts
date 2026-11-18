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
import { installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { openDriveLink } from "./drive-links";
import { readSignedDrive } from "./drive-signed";
import { driveRead } from "./system-tools/drive";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";
import { sealLogin } from "./testing/sealed-login";

/**
 * 드라이브의 링크를 앱의 화면으로 연다(2026-11-06). 시험 앱 서버 하나가 `open_page`(화면 프레임이 있는 도구)를 낸다. 같은 서버를 번호만 다르게 여러 앱으로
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
            { name: "show_pdf", inputSchema: { type: "object", properties: { url: { type: "string" }, name: { type: "string" }, mediaType: { type: "string" } } }, annotations: { readOnlyHint: true }, _meta: { ui: { resourceUri: "ui://docs/pdf.html" } } },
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

const fileApp = (id: string, name: string, mediaTypes: ReadonlyArray<string>) => ({ id, name, server: { url: `${base}/mcp` }, permissions: ["drive.open"], opens: [{ mediaTypes, tool: "show_pdf" }] });

/** 공용 공간에 파일 하나를 쓰고 그 경로를 돌려준다 */
const saveFile = async (path: string, text: string, mediaType: string): Promise<string> =>
{
    await writeDriveFile(org, { path, content: new TextEncoder().encode(text), mediaType }, { type: "user_actor", userId: LOCAL_USER.id }, config);

    return path;
};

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
    await installWithConsent(fileApp("pdf-a", "문서 보기", ["application/pdf"]), ["drive.open"], config);
    await installWithConsent(fileApp("pdf-b", "스캔 보기", ["application/pdf", "image/*"]), ["drive.open"], config);
    await installWithConsent(fileApp("pdf-quiet", "조용한 보기", ["application/pdf"]), [], config);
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
    it("열 수 있는 앱이 없는 링크는 앱 서버도 바깥 주소도 호출하지 않고 링크만 돌려준다(창이 패널과 새 탭으로 연다)", async () =>
    {
        const path = await saveLink("바깥", "https://elsewhere.example/a");
        const before = calls.length;

        expect(await openDriveLink(org, path, {}, config)).toEqual({ kind: "none", link: { url: "https://elsewhere.example/a" } });
        expect(calls.length).toBe(before);
    });

    it("열 수 있는 앱이 하나여도 처음에는 선택하게 하고(보안 리뷰 2026-11-06), 선택하면 그 앱의 도구를 { url } 로 호출해 화면의 프레임 · 넣은 값 · 답을 돌려준다", async () =>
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

    it("열 수 있는 앱이 여럿이면 처음에는 「드라이브 링크 열기」를 가진 앱만 세워 선택하게 하고, 「항상 이 앱으로 열기」로 선택하면 다음부터 선택하지 않고 그 앱으로 연다", async () =>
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

    it("기억은 사람마다라, 같은 링크라도 다른 사람에게는 선택하게 한다", async () =>
    {
        const path = await saveLink("동료도", "https://team.docs.example/plan");
        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
        // ⚠ 앱과 그 동의는 사람마다다(2026-11-18). 동료도 같은 두 앱을 추가하고 「드라이브 링크 열기」를 허용했다
        await installWithConsent(app("docs-a", "문서 갑", ["https://*.docs.example/*"]), ["drive.open"], colleague);
        await installWithConsent(app("docs-b", "문서 을", ["https://*.docs.example/*"]), ["drive.open"], colleague);

        expect(await openDriveLink(org, path, {}, colleague)).toMatchObject({ kind: "choose" });
    });

    it("「다른 앱으로 열기」는 기억을 삭제하고 다시 선택하게 하며, 선택하기만 하고 기억하지 않으면 다음에도 선택하게 한다", async () =>
    {
        const path = await saveLink("다시 선택하기", "https://wiki.docs.example/a");

        await openDriveLink(org, path, { appId: "docs-a", remember: true }, config);

        expect(await openDriveLink(org, path, { ask: true }, config)).toMatchObject({ kind: "choose" });
        expect(await openDriveLink(org, path, { appId: "docs-b" }, config)).toMatchObject({ kind: "opened", opener: { appId: "docs-b" }, remembered: false });
        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose" });
    });

    it("기억한 앱의 「드라이브 링크 열기」 동의를 거두면 다음 열기부터 그 앱은 빠지고, 남은 앱이 하나여도 다시 선택하게 한다", async () =>
    {
        const path = await saveLink("거두기", "https://notes.docs.example/a");

        await openDriveLink(org, path, { appId: "docs-b", remember: true }, config);
        await setAppGrant("docs-b", [], config);

        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose", openers: [{ appId: "docs-a" }] });
        expect(await openDriveLink(org, path, { appId: "docs-b" }, config)).toMatchObject({ kind: "choose", openers: [{ appId: "docs-a" }] });

        await setAppGrant("docs-b", ["drive.open"], config);
    });

    it("링크를 여는 도구가 읽기 전용(readOnlyHint)이 아니면 호출하지 않고 열지 못했다고 답한다(보안 리뷰 2026-11-06)", async () =>
    {
        await installWithConsent(app("writer", "쓰는 앱", ["https://writer.example/*"], "save_page"), ["drive.open"], config);

        const before = calls.length;

        expect(await openDriveLink(org, await saveLink("쓰는 링크", "https://writer.example/x"), { appId: "writer" }, config)).toMatchObject({ kind: "failed", reason: "not-read-only" });
        expect(calls.length).toBe(before);
    });

    it("선택한 도구에 화면이 없으면 열지 못했다고 답한다", async () =>
    {
        expect(await openDriveLink(org, await saveLink("화면 없음", "https://plain.example/x"), { appId: "no-view" }, config)).toMatchObject({ kind: "failed", reason: "no-widget" });
    });

    it("없거나 읽지 못하는 파일은 없는 것으로, 링크가 아닌 파일은 링크로 읽지 않고 파일로 연다", async () =>
    {
        await writeDriveFile(org, { path: "메모.md", content: '{"url":"https://solo.example/"}' }, { type: "user_actor", userId: LOCAL_USER.id }, config);

        expect(await openDriveLink(org, "없는.link", {}, config)).toEqual({ kind: "missing" });
        expect(await openDriveLink(org, "메모.md", {}, config)).toEqual({ kind: "none", link: { url: "메모.md", title: "메모.md" } });
    });

    it("에이전트가 drive.read 로 링크 파일을 읽으면 주소와, 그 주소를 열 수 있는 앱과 모델이 호출할 도구 이름을 함께 받는다", async () =>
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

    const connect = async (): Promise<void> =>
    {
        const started = await startAppConnect("secure-docs", {}, config);
        const location = started.ok ? ((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "") : "";

        await finishAppConnect("secure-docs", Object.fromEntries(new URL(location).searchParams), config);
    };

    it("지켜지는 앱은 여는 사람이 맺은 연결로만 열고, 그 사람이 연결하지 않았으면 연결부터 하라고 답한다", async () =>
    {
        const path = await saveLink("지켜짐", "https://secure.example/a");

        expect(await openDriveLink(org, path, { appId: "secure-docs" }, config)).toMatchObject({ kind: "connect", opener: { appId: "secure-docs" } });

        await connect();

        const opened = await openDriveLink(org, path, { appId: "secure-docs" }, config);

        // ⚠ 시험 서버의 도구에는 화면이 없다. 연결부터 하라는 답이 아니면 그 사람의 토큰으로 도구 목록을 읽은 것이다
        expect(opened).toMatchObject({ kind: "failed", reason: "no-widget" });
        expect(secure.records.mcp.at(-1)?.authorization).toMatch(/^Bearer /);
    });
});

describe("드라이브의 파일을 형식으로 열기", () =>
{
    /** 조직이 정해지지 않은 시스템의 설정. 창구가 토큰만 받는 길과 같다 */
    const systemConfig = (): KernelConfig => ({ ...config, tenantId: "" });

    const argsOf = (opened: Awaited<ReturnType<typeof openDriveLink>>): { readonly url: string; readonly name: string; readonly mediaType: string } =>
    {
        if (opened.kind !== "opened")
        {
            throw new Error(`열리지 않았어요: ${opened.kind}`);
        }

        return opened.widget.input as { readonly url: string; readonly name: string; readonly mediaType: string };
    };

    const tokenOf = (url: string): string => new URL(url).searchParams.get("token") ?? "";

    it("열 수 있는 앱이 없는 형식은 앱 서버를 호출하지 않고 none 으로 답한다(창이 미리 보기로 둔다)", async () =>
    {
        const path = await saveFile("문서/메모.txt", "안녕", "text/plain");
        const before = calls.length;

        expect(await openDriveLink(org, path, {}, config)).toEqual({ kind: "none", link: { url: path, title: "메모.txt" } });
        expect(calls.length).toBe(before);
    });

    it("형식이 맞고 「드라이브 링크 열기」에 동의한 앱만 세워 선택하게 하고, 선택하면 서명한 다운로드하기 주소와 이름 · 형식을 넣어 도구를 호출한다", async () =>
    {
        const path = await saveFile("계약/계약서.pdf", "%PDF-1.4 계약", "application/pdf");

        expect(await openDriveLink(org, path, {}, config)).toMatchObject({ kind: "choose", openers: [{ appId: "pdf-a" }, { appId: "pdf-b" }] });

        const opened = await openDriveLink(org, path, { appId: "pdf-a" }, config);
        const input = argsOf(opened);

        expect(opened).toMatchObject({ kind: "opened", opener: { appId: "pdf-a", tool: "show_pdf" }, remembered: false, widget: { resourceUri: "ui://docs/pdf.html" } });
        expect(input).toMatchObject({ name: "계약서.pdf", mediaType: "application/pdf" });
        expect(input.url.startsWith("http://127.0.0.1:3800/api/drive/signed?")).toBe(true);
        expect(calls.at(-1)).toEqual({ name: "show_pdf", args: input });
    });

    it("주소는 불투명한 토큰이라 조직 · 공간 · 경로를 싣지 않고, 그 버전의 바이트를 5분 동안만 준다", async () =>
    {
        const path = await saveFile("계약/주소.pdf", "%PDF 원본", "application/pdf");
        const url = argsOf(await openDriveLink(org, path, { appId: "pdf-a" }, config)).url;
        const token = tokenOf(url);
        const now = Date.now();

        expect([...new URL(url).searchParams.keys()]).toEqual(["token"]);
        expect(url).not.toContain(encodeURIComponent("계약"));
        expect(url).not.toContain(config.tenantId);
        expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

        const read = await readSignedDrive(token, systemConfig(), now);

        expect(read.ok && new TextDecoder().decode(read.bytes)).toBe("%PDF 원본");
        expect(read).toMatchObject({ ok: true, name: "주소.pdf", mediaType: "application/pdf" });
        expect(await readSignedDrive(token, systemConfig(), now + 6 * 60 * 1000)).toEqual({ ok: false, reason: "expired" });
        expect(await readSignedDrive(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`, systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await readSignedDrive("짧음", systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await readSignedDrive(`${token}\n`, systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await readSignedDrive(`${token}A`, systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await readSignedDrive("A".repeat(43), systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
        expect(await readSignedDrive("", systemConfig(), now)).toEqual({ ok: false, reason: "forbidden" });
    });

    it("앱이 처음 받은 때가 DB 에 남고, 그 앱의 받은 줄로 나열된다", async () =>
    {
        const path = await saveFile("계약/기록.pdf", "%PDF 기록", "application/pdf");
        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-b" }, config)).url);
        const before = (await config.store.listDriveDownloads(config.tenantId, "pdf-b")).filter((row) => row.path === path);

        expect(before).toMatchObject([{ appId: "pdf-b", path, version: 1 }]);
        expect(before[0]?.receivedAt).toBeUndefined();
        expect((await readSignedDrive(token, systemConfig())).ok).toBe(true);
        expect((await config.store.listDriveDownloads(config.tenantId, "pdf-b")).find((row) => row.path === path)?.receivedAt).toBeDefined();
    });

    it("받지 못한 부름(동의를 거뒀거나 파일이 없는)은 받은 때를 남기지 않고, 5분 안에는 같은 토큰으로 다시 받을 수 있다", async () =>
    {
        const path = await saveFile("계약/오기록.pdf", "%PDF 오기록", "application/pdf");

        await installWithConsent(fileApp("pdf-gone", "사라질 보기", ["application/pdf"]), ["drive.open"], config);

        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-gone" }, config)).url);

        await setAppGrant("pdf-gone", [], config);

        expect(await readSignedDrive(token, systemConfig())).toEqual({ ok: false, reason: "forbidden" });
        expect((await config.store.listDriveDownloads(config.tenantId, "pdf-gone"))[0]?.receivedAt).toBeUndefined();

        const again = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-b" }, config)).url);

        expect((await readSignedDrive(again, systemConfig())).ok).toBe(true);
        expect((await readSignedDrive(again, systemConfig())).ok).toBe(true);
    });

    it("동의는 사람마다라, 그 앱을 먼저 추가한 다른 사람이 「드라이브 링크 열기」를 허용하지 않았어도 허용한 사람이 남아 있으면 받는다", async () =>
    {
        const path = await saveFile("계약/먼저.pdf", "%PDF 먼저", "application/pdf");
        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);
        const app = fileApp("pdf-shared", "함께 보기", ["application/pdf"]);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
        // 동료가 먼저 추가하고 허용하지 않았다. 나는 뒤에 추가하고 허용했다
        await installWithConsent(app, [], colleague, new Date("2026-11-01T00:00:00.000Z"));
        await installWithConsent(app, ["drive.open"], config, new Date("2026-11-02T00:00:00.000Z"));

        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-shared" }, config)).url);

        expect((await readSignedDrive(token, systemConfig())).ok).toBe(true);

        await setAppGrant("pdf-shared", [], config);

        expect(await readSignedDrive(token, systemConfig())).toEqual({ ok: false, reason: "forbidden" });
    });

    it("토큰이 가리키는 조직의 파일만 읽고, 다른 조직의 설정으로 호출해도 그 줄의 조직으로 읽는다", async () =>
    {
        const path = await saveFile("계약/조직.pdf", "%PDF 조직", "application/pdf");
        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-a" }, config)).url);
        const read = await readSignedDrive(token, { ...config, tenantId: "other-tenant" });

        expect(read.ok && new TextDecoder().decode(read.bytes)).toBe("%PDF 조직");
    });

    it("받는 때에 그 앱이 「드라이브 링크 열기」 동의를 거뒀으면 5분이 남았어도 받지 못한다", async () =>
    {
        const path = await saveFile("계약/거둠.pdf", "%PDF 거둠", "application/pdf");

        await installWithConsent(fileApp("pdf-temp", "잠깐 보기", ["application/pdf"]), ["drive.open"], config);

        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-temp" }, config)).url);

        expect((await readSignedDrive(token, systemConfig())).ok).toBe(true);

        await setAppGrant("pdf-temp", [], config);

        expect(await readSignedDrive(token, systemConfig())).toEqual({ ok: false, reason: "forbidden" });
    });

    it("파일 이름의 제어 문자와 방향을 바꾸는 문자는 앱에 넘기기 전에 걷는다", async () =>
    {
        const path = await saveFile("계약/위험\u202e.pdf", "%PDF", "application/pdf");

        expect(argsOf(await openDriveLink(org, path, { appId: "pdf-a" }, config)).name).toBe("위험.pdf");
    });

    it("주소를 지은 뒤 파일을 고쳐도 주소는 지은 때의 버전을 준다", async () =>
    {
        const path = await saveFile("계약/버전.pdf", "%PDF 첫 버전", "application/pdf");
        const token = tokenOf(argsOf(await openDriveLink(org, path, { appId: "pdf-a" }, config)).url);

        await writeDriveFile(org, { path, content: new TextEncoder().encode("%PDF 둘째 버전"), mediaType: "application/pdf", baseVersion: 1 }, { type: "user_actor", userId: LOCAL_USER.id }, config);

        const read = await readSignedDrive(token, systemConfig());

        expect(read.ok && new TextDecoder().decode(read.bytes)).toBe("%PDF 첫 버전");
    });

    it("「항상 이 앱으로 열기」는 형식마다 한 줄이라, 같은 형식의 다른 파일은 선택하지 않고 열고 다른 형식은 선택하게 한다", async () =>
    {
        const first = await saveFile("기억/하나.pdf", "%PDF 1", "application/pdf");
        const second = await saveFile("기억/둘.pdf", "%PDF 2", "application/pdf");
        const picture = await saveFile("기억/그림.png", "png", "image/png");

        expect(await openDriveLink(org, first, { appId: "pdf-b", remember: true }, config)).toMatchObject({ kind: "opened", opener: { appId: "pdf-b" }, remembered: true });
        expect(await openDriveLink(org, second, {}, config)).toMatchObject({ kind: "opened", opener: { appId: "pdf-b" }, remembered: true });
        expect(await openDriveLink(org, picture, {}, config)).toMatchObject({ kind: "choose", openers: [{ appId: "pdf-b" }] });
        expect(await config.store.getLinkPreference(config.tenantId, LOCAL_USER.id, "type/application/pdf")).toMatchObject({ appId: "pdf-b" });
        expect(await openDriveLink(org, second, { ask: true }, config)).toMatchObject({ kind: "choose" });
    });

    it("읽지 못하는 파일은 없는 것으로 답하고 서명한 주소를 짓지 않는다", async () =>
    {
        const before = calls.length;

        expect(await openDriveLink(org, "없는/파일.pdf", { appId: "pdf-a" }, config)).toEqual({ kind: "missing" });
        expect(calls.length).toBe(before);
    });
});
