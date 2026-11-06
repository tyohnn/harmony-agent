import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { ORG_HOLDER } from "@os-playground/apps";
import type { AppContext } from "@os-playground/session";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appConnection, finishAppConnect, startAppConnect } from "./app-auth/connect";
import { sessionConnection } from "./app-auth/connections";
import type { SessionFile } from "./app-files";
import { appTurn, toolChallenge, widgetImages, withAppContext } from "./app-turn";
import { installApp } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import type { RunContext } from "./run";
import { sessionInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp, type OAuthAppOptions } from "./testing/oauth-app";
import { callWidgetTool } from "./widget-calls";

/**
 * ChatGPT Apps SDK 와 견주어 채운 것(커널 쪽): 도구의 `securitySchemes`, 도구 결과의 `mcp/www_authenticate`, `openai/profile` 의 계정,
 * 화면이 부른 도구의 힌트, 모델의 맥락에서 빼는 도구, 화면 상태의 그림. 앱 서버는 시험 앱 서버의 섞인 인증 모드(`testing/mixed-tools.ts`)다.
 */
const TEST_KEY = Buffer.alloc(32, 9).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
let root = "";
let config: KernelConfig;
let server: OAuthApp | undefined;

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, signal: new AbortController().signal });

const start = async (options: Partial<OAuthAppOptions> = {}): Promise<OAuthApp> =>
{
    server = await startOAuthApp({ mixed: true, era: "modern", ...options });
    await installApp({ id: "mixed-app", name: "섞인 앱", server: { url: server.url }, permissions: [] }, config);

    return server;
};

/** 사람의 브라우저 대신 인가 주소를 부르고 넘겨받은 콜백을 커널에 준다. 조직 공개 줄을 맺는다(로컬 조직의 소유자가 부른다) */
const connect = async (appId = "mixed-app"): Promise<URLSearchParams> =>
{
    const started = await startAppConnect(appId, { holder: ORG_HOLDER }, config);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    const location = (await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "";

    await finishAppConnect(appId, Object.fromEntries(new URL(location).searchParams), config);

    return new URL(started.authorizationUrl).searchParams;
};

const reached = (app: OAuthApp): ReadonlyArray<string> => app.records.mixedCalls.map((call) => call.name);

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-chatgpt-tools-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
});

beforeEach(() =>
{
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
});

afterEach(async () =>
{
    await server?.close();
    server = undefined;
});

afterAll(() =>
{
    process.env.KERNEL_VAULT_KEY = saved.key;
    process.env.OS_PUBLIC_URL = saved.publicUrl;
    rmSync(root, { recursive: true, force: true });
});

describe("도구의 인증 방식(securitySchemes)과 도구 결과의 도전(mcp/www_authenticate)", () =>
{
    it("전송이 열린 앱도 도구가 oauth2 를 적었으면 지켜지는 앱이고, 두드림이 401 이 아니어도 잘 알려진 주소로 발견해 도구들의 범위로 연결한다", async () =>
    {
        const app = await start();

        expect(await appConnection({ id: "mixed-app", name: "섞인 앱", server: { url: app.url }, permissions: [] }, ORG_HOLDER, config)).toMatchObject({ state: "not-connected", protected: true });

        const asked = await connect();

        expect(asked.get("scope")?.split(" ")).toEqual(expect.arrayContaining(["cards.read", "cards.write"]));
        expect(asked.get("resource")).toBe(app.url);
    });

    it("대화 안의 화면이 보일 연결도 전송이 열린 앱의 도구가 oauth2 를 적었으면 지켜지는 앱으로 알고, 맺는 자리를 가리킨다", async () =>
    {
        const app = await start();
        const sessionId = await sessionInLedger(config);

        expect(await sessionConnection({ id: "mixed-app", name: "섞인 앱", server: { url: app.url }, permissions: [] }, sessionId, config)).toMatchObject({ state: "not-connected", protected: true });
    });

    it("연결한 앱의 연결 상태는 openai/profile 이 붙은 읽기 전용 도구로 읽은 계정의 이름을 싣는다", async () =>
    {
        const app = await start();

        await connect();

        expect(await appConnection({ id: "mixed-app", name: "섞인 앱", server: { url: app.url }, permissions: [] }, ORG_HOLDER, config)).toMatchObject({ state: "connected", protected: true, account: { id: "u1", label: "김하나" } });
    });

    it("연결하지 않은 앱의 oauth2 도구를 화면이 부르면 서버에 보내지 않고 연결부터 청하고, noauth 를 함께 적은 도구는 연결 없이 부른다", async () =>
    {
        const app = await start();

        expect(await callWidgetTool("mixed-app", "add_card", {}, {}, config)).toEqual({ ok: false, reason: "auth-required" });
        expect(await callWidgetTool("mixed-app", "list_cards", {}, {}, config)).toMatchObject({ ok: true });
        expect(reached(app)).toEqual(["list_cards"]);
    });

    it("도구가 오류 결과에 mcp/www_authenticate 를 실으면 401 과 같은 처리기를 지나, 연결하지 않은 앱이면 연결부터 청한다", async () =>
    {
        await start();

        expect(await callWidgetTool("mixed-app", "read_conversation", {}, {}, config)).toEqual({ ok: false, reason: "auth-required" });
        expect(await config.store.getAppCredential(config.tenantId, "mixed-app", ORG_HOLDER)).toBeUndefined();
    });

    it("연결한 앱의 도구가 insufficient_scope 도전을 실으면 받은 범위와 도전의 범위를 합쳐 적고 다시 연결(scope)로 둔다", async () =>
    {
        await start({ grantScope: "cards.read" });
        await connect();

        expect(await callWidgetTool("mixed-app", "export_cards", {}, {}, config)).toEqual({ ok: false, reason: "insufficient-scope" });
        expect(await config.store.getAppCredential(config.tenantId, "mixed-app", ORG_HOLDER)).toMatchObject({ status: "needs-reconnect", reason: "scope", requiredScope: expect.stringContaining("cards.write") });
    });

    it("연결한 앱이라도 받은 범위가 도구의 oauth2 범위를 담지 못하면 서버에 보내지 않고 범위를 적어 단계 올리기로 잇는다", async () =>
    {
        const app = await start({ grantScope: "cards.read" });

        await connect();

        expect(await callWidgetTool("mixed-app", "add_card", {}, {}, config)).toEqual({ ok: false, reason: "insufficient-scope" });
        expect(reached(app)).not.toContain("add_card");
        expect((await config.store.getAppCredential(config.tenantId, "mixed-app", ORG_HOLDER))?.requiredScope).toContain("cards.write");
    });

    it("실물 차례는 화면만 부르는 도구(openai/visibility: private)와 연결하지 않은 앱의 oauth2 도구를 모델의 맥락에서 빼고, 묻지 않는 도구에도 넣지 않는다", async () =>
    {
        const app = await start();
        const turn = await appTurn([{ id: "mixed-app", name: "섞인 앱", server: { url: app.url }, permissions: [] }], "s1", context(), config);

        expect([...turn.disallowedTools].sort()).toEqual(["mcp__mixed-app__add_card", "mcp__mixed-app__secret_tool", "mcp__mixed-app__whoami"]);
        expect([...turn.allowedTools].sort()).toEqual(["mcp__mixed-app__list_cards", "mcp__mixed-app__read_conversation"]);
    });

    it("연결한 뒤의 실물 차례는 받은 범위로 부를 수 있는 oauth2 도구를 모델에 돌려준다", async () =>
    {
        const app = await start();

        await connect();

        const turn = await appTurn([{ id: "mixed-app", name: "섞인 앱", server: { url: app.url }, permissions: [] }], "s1", context(), config);

        expect(turn.disallowedTools).toEqual(["mcp__mixed-app__secret_tool"]);
        expect(turn.allowedTools).toContain("mcp__mixed-app__whoami");
    });
});

describe("화면이 부른 도구의 힌트", () =>
{
    it("_meta 에 앱마다 다른 가명(openai/subject · openai/organization) · 세션의 가명 · 좌표 없는 지역을 싣는다", async () =>
    {
        const app = await start();
        const sessionId = await sessionInLedger(config);

        await installApp({ id: "other-app", name: "다른 앱", server: { url: app.url }, permissions: [] }, config);
        await callWidgetTool("mixed-app", "list_cards", {}, { sessionId, locale: "ko-KR", timeZone: "Asia/Seoul" }, config);
        await callWidgetTool("other-app", "list_cards", {}, { sessionId, locale: "ko-KR", timeZone: "Asia/Seoul" }, config);

        const [first, second] = app.records.mixedCalls.map((call) => call.meta as Record<string, unknown>);

        expect(first).toMatchObject({ "openai/locale": "ko-KR", "openai/userLocation": { timezone: "Asia/Seoul", country: "KR" } });
        expect(first?.["openai/subject"]).toMatch(/^[0-9a-f]{32}$/);
        expect(first?.["openai/organization"]).toMatch(/^[0-9a-f]{32}$/);
        expect(first?.["openai/session"]).toMatch(/^[0-9a-f]{32}$/);
        expect(first?.["openai/session"]).not.toBe(sessionId);
        expect(second?.["openai/subject"]).not.toBe(first?.["openai/subject"]);
        expect(second?.["openai/organization"]).not.toBe(first?.["openai/organization"]);
        expect(JSON.stringify(first?.["openai/userLocation"])).not.toMatch(/latitude|longitude|city/);
    });
});

describe("모델이 부른 앱 도구의 도전과 화면 상태의 그림", () =>
{
    it("도구 결과를 실은 SDK 메시지의 tool_use_result 에서 mcp/www_authenticate 도전을 읽고, 다른 호출의 결과는 보지 않는다", () =>
    {
        const raw = {
            type: "user",
            message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true }] },
            tool_use_result: { content: [], _meta: { "mcp/www_authenticate": "Bearer error=\"invalid_token\"" } },
        };

        expect(toolChallenge(raw, "t1")).toEqual({ error: "invalid_token" });
        expect(toolChallenge(raw, "t2")).toBeUndefined();
    });

    it("화면 상태의 imageIds 는 이 세션의 그림 파일만 그림 첨부가 되고, 앱이 지어 낸 번호와 그림이 아닌 파일은 버린다", () =>
    {
        const files: ReadonlyArray<SessionFile> = [
            { fileId: "file_a", name: "board.png", mediaType: "image/png", size: 3, path: ".attachments/1-board.png", source: "widget" },
            { fileId: "file_b", name: "memo.txt", mediaType: "text/plain", size: 3, path: ".attachments/2-memo.txt", source: "widget" },
        ];
        const contexts: ReadonlyArray<AppContext> = [{ appId: "todo", toolUseId: "t1", source: "state", text: "골랐어요", images: ["file_a", "file_b", "file_made_up"] }];

        expect(widgetImages(contexts, files)).toEqual([{ kind: "image", name: "board.png", mediaType: "image/png", size: 3, path: ".attachments/1-board.png" }]);
    });

    it("그림이 붙은 화면 상태의 틀에는 몇 장인지만 적고 번호는 싣지 않는다", () =>
    {
        expect(withAppContext("봐 줘", [{ appId: "todo", toolUseId: "t1", source: "state", text: "골랐어요", images: ["file_a"] }])).toBe("<widget-state app=\"todo\" images=\"1\">\n골랐어요\n</widget-state>\n\n봐 줘");
    });
});
