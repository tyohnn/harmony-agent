import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appTurn } from "../app-turn";
import { callAppTool, installApp } from "../apps";
import { localConfig, type KernelConfig } from "../config";
import type { RunContext } from "../run";
import { widgetList } from "../widget-calls";
import { startOAuthApp, type OAuthApp, type OAuthAppOptions } from "../testing/oauth-app";
import { appConnection, disconnectApp, finishAppConnect, startAppConnect, type ConnectFinish } from "./connect";
import { keyId, keyIdOf } from "../vault";
import { bearerFor } from "./credentials";

/**
 * 원격 앱 서버의 OAuth 2.1(7b-2). 시험 앱 서버(`testing/oauth-app.ts`)가 MCP 서버 · 보호 자원 메타데이터 · 인가 서버를 함께 맡는다.
 * 사람의 브라우저는 인가 주소를 넘겨주기 없이 호출하고 `Location` 의 콜백을 그대로 커널에 넘기는 것으로 흉내 낸다.
 *
 * ⚠ 금고의 키는 고정한 시험 키다(`KERNEL_VAULT_KEY`). 셸의 바깥 주소는 루프백 http 라서 등록은 동적 등록으로 떨어진다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
let root = "";
let baseConfig: KernelConfig;
let config: KernelConfig;
let app: OAuthApp | undefined;

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal });

const serve = async (options: Partial<OAuthAppOptions> = {}, manifest: Record<string, unknown> = {}): Promise<OAuthApp> =>
{
    app = await startOAuthApp(options);
    await installApp({ id: "secure-app", name: "지켜지는 앱", server: { url: app.url }, permissions: [], ...manifest }, config);

    return app;
};

/** 「연결하기」부터 콜백까지. 사람의 브라우저 대신 인가 주소를 호출하고 넘겨받은 콜백을 커널에 준다 */
const connect = async (appId = "secure-app", tamper: (params: URLSearchParams) => void = () => undefined): Promise<ConnectFinish> =>
{
    const started = await startAppConnect(appId, { returnTo: "/sessions/abc", holder: "org" }, config);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    const location = (await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "";
    const params = new URL(location).searchParams;

    tamper(params);

    return finishAppConnect(appId, Object.fromEntries(params), config);
};

const lastAuthorization = (server: OAuthApp): string | undefined => server.records.mcp.at(-1)?.authorization;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-app-auth-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
    baseConfig = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root);
});

beforeEach(() =>
{
    config = { ...baseConfig, store: memoryStore() };
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
});

afterEach(async () =>
{
    await app?.close();
    app = undefined;
});

afterAll(() =>
{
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

describe("연결하기", () =>
{
    it("401 의 도전에서 보호 자원과 인가 서버를 찾아 동적 등록하고, PKCE S256 · state · resource · 범위를 담은 인가 주소를 준다", async () =>
    {
        const server = await serve();
        const started = await startAppConnect("secure-app", { returnTo: "/apps", holder: "org" }, config);
        const url = new URL(started.ok ? started.authorizationUrl : "http://x");

        expect(started.ok).toBe(true);
        expect(url.origin + url.pathname).toBe(`${server.base}/as/authorize`);
        expect(url.searchParams.get("code_challenge_method")).toBe("S256");
        expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{32}$/);
        expect(url.searchParams.get("resource")).toBe(server.url);
        expect(url.searchParams.get("scope")).toBe("cards.read cards.write offline_access");
        expect(url.searchParams.get("redirect_uri")).toBe("http://127.0.0.1:3800/api/apps/secure-app/oauth/callback");
        expect(server.records.register).toEqual([expect.objectContaining({ application_type: "native", token_endpoint_auth_method: "none", redirect_uris: ["http://127.0.0.1:3800/api/apps/secure-app/oauth/callback"] })]);
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toMatchObject({ status: "pending", pending: expect.stringMatching(/^v1\./) });
    });

    it("다시 연결하면 지난번 동적 등록의 번호를 다시 쓰지 않고 새로 등록한다(인가 서버가 그 번호를 잊었어도 다시 맺어진다)", async () =>
    {
        const server = await serve();

        await connect();
        await connect();

        const [first, second] = server.records.authorize.map((params) => params.get("client_id"));

        expect(server.records.register).toHaveLength(2);
        expect(second).not.toBe(first);
    });

    it("콜백이 코드를 code_verifier · resource 와 함께 토큰으로 바꾸고, 토큰은 봉인해 금고에 두어 DB 에 평문이 없다", async () =>
    {
        const server = await serve();
        const finished = await connect();
        const credential = await config.store.getAppCredential(config.tenantId, "secure-app", "org");
        const [exchange] = server.records.token;

        expect(finished).toEqual({ ok: true, returnTo: "/sessions/abc" });
        expect(exchange?.get("grant_type")).toBe("authorization_code");
        expect(exchange?.get("resource")).toBe(server.url);
        expect(exchange?.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(credential).toMatchObject({ status: "connected", issuer: server.issuer, resource: server.url, scope: "cards.read cards.write offline_access", sealed: expect.stringMatching(/^v1\./) });
        expect(credential?.pending).toBeUndefined();
        // ⚠ 봉인한 값(base64url)에도 `at_` · `rt_` 가 우연히 들어갈 수 있다. 시험 서버가 내주는 토큰의 모양(접두어와 hex 24자)이 앞뒤에 다른
        //    base64url 글자 없이 선 것만 찾는다
        expect(JSON.stringify(credential)).not.toMatch(/(?<![A-Za-z0-9_-])(?:at|rt)_[0-9a-f]{24}(?![0-9a-f])/);
        expect(await appConnection({ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }, "org", config)).toMatchObject({ state: "connected", protected: true });
    });

    it("지켜지지 않는 서버는 연결하기가 발견에서 멈추고, 화면은 연결하기를 세우지 않는다", async () =>
    {
        const server = await serve();

        await installApp({ id: "open-app", name: "열린 앱", server: { url: `${server.base}/plain` }, permissions: [] }, config);

        expect(await startAppConnect("open-app", { holder: "org" }, config)).toEqual({ ok: false, reason: "unprotected" });
        expect(await appConnection({ id: "open-app", name: "x", server: { url: `${server.base}/plain` }, permissions: [] }, "org", config)).toEqual({ state: "not-connected", protected: false, holder: "org", manageable: true, methods: ["oauth"] });
    });

    it("CIMD 를 받는 인가 서버에 셸이 https 로 서 있으면 CIMD 주소를 client_id 로 쓰고 등록하지 않는다", async () =>
    {
        process.env.OS_PUBLIC_URL = "https://os.example.test";

        const server = await serve({ cimd: true });
        const finished = await connect();

        expect(server.records.register).toEqual([]);
        expect(server.records.authorize[0]?.get("client_id")).toBe("https://os.example.test/oauth/client-metadata.json");
        expect(server.records.authorize[0]?.get("redirect_uri")).toBe("https://os.example.test/api/apps/secure-app/oauth/callback");
        expect(finished.ok).toBe(true);
    });

    it("매니페스트에 미리 등록한 번호가 있으면 그 번호를 쓰고 등록하지 않는다", async () =>
    {
        const server = await serve({ preRegistered: { clientId: "given-client", redirectUris: ["http://127.0.0.1:3800/api/apps/secure-app/oauth/callback"] } }, { oauth: { clientId: "given-client" } });

        expect((await connect()).ok).toBe(true);
        expect(server.records.register).toEqual([]);
        expect(server.records.authorize[0]?.get("client_id")).toBe("given-client");
    });

    it("콜백의 iss 가 적어 둔 issuer 와 다르면 코드를 토큰 끝점에 보내지 않고, 인가 서버가 iss 를 담는다고 했는데 없어도 버린다", async () =>
    {
        const server = await serve({ iss: "wrong" });

        expect(await connect()).toEqual({ ok: false, reason: "issuer", returnTo: "/sessions/abc" });
        server.options.iss = "omit";
        expect(await connect()).toEqual({ ok: false, reason: "issuer", returnTo: "/sessions/abc" });
        expect(server.records.token).toEqual([]);
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toBeUndefined();
    });

    it("콜백의 state 가 다르면 흐름을 삭제하지 않아, 사람이 진행 중인 흐름은 그대로 마친다", async () =>
    {
        const server = await serve();
        const started = await startAppConnect("secure-app", { holder: "org" }, config);
        const location = new URL((await fetch(started.ok ? started.authorizationUrl : "", { redirect: "manual" })).headers.get("location") ?? "");
        const params = Object.fromEntries(location.searchParams);

        expect(await finishAppConnect("secure-app", { ...params, state: "forged" }, config)).toEqual({ ok: false, reason: "state", returnTo: "/apps" });
        expect(server.records.token).toEqual([]);
        expect(await finishAppConnect("secure-app", params, config)).toEqual({ ok: true, returnTo: "/apps" });
    });
});

describe("토큰을 쓰는 두 길", () =>
{
    for (const era of ["legacy", "modern"] as const)
    {
        it(`화면 경로(커널의 MCP 클라이언트)와 모델 경로(SDK 의 mcpServers 헤더)가 같은 토큰을 Bearer 로 보낸다: ${era === "legacy" ? "2025-11-25 서버는 initialize 로" : "2026-07-28 서버는 요청마다 _meta 로"}`, async () =>
        {
            const server = await serve({ era });

            await connect();

            const called = await callAppTool("secure-app", "list_cards", {}, {}, config);
            const token = lastAuthorization(server);
            const turn = await appTurn([{ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }], "s1", context(), config);

            expect(called.ok).toBe(true);
            expect(await widgetList("secure-app", "tools", config)).toMatchObject({ ok: true, value: { tools: [{ name: "list_cards" }, { name: "add_card" }] } });
            expect(token).toMatch(/^Bearer at_/);
            expect(turn.servers["secure-app"]?.headers?.Authorization).toBe(token);
            expect(turn.servers["secure-app"]?.headers?.["x-os-playground-session"]).toBe("s1");
            expect(server.records.calls).toEqual(["list_cards"]);
            expect(server.records.mcp.map((request) => request.version)).toContain(era === "legacy" ? "2025-11-25" : "2026-07-28");
            expect(server.records.mcp.some((request) => request.method === "initialize")).toBe(era === "legacy");
        });
    }

    it("연결하지 않은 앱은 화면 길에서 연결부터 하라는 답을 받고, 모델 길에는 넘기지 않는다", async () =>
    {
        const server = await serve();
        const turn = await appTurn([{ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }], "s1", context(), config);

        expect(await callAppTool("secure-app", "list_cards", {}, {}, config)).toEqual({ ok: false, reason: "auth-required" });
        expect(await widgetList("secure-app", "tools", config)).toEqual({ ok: false, reason: "auth-required" });
        expect(turn.servers).toEqual({});
        expect(await appConnection({ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }, "org", config)).toEqual({ state: "not-connected", protected: true, holder: "org", manageable: true, methods: ["oauth"] });
    });
});

describe("갱신과 다시 연결", () =>
{
    it("접근 토큰이 끝나 가면 갱신 토큰을 resource 와 함께 보내 바꾸고, 돌려받은 갱신 토큰을 봉인해 적는다", async () =>
    {
        const server = await serve({ tokenTtlSec: 30 });

        await connect();

        const first = await config.store.getAppCredential(config.tenantId, "secure-app", "org");

        expect((await callAppTool("secure-app", "list_cards", {}, {}, config)).ok).toBe(true);

        const refreshed = server.records.token.filter((form) => form.get("grant_type") === "refresh_token");
        const second = await config.store.getAppCredential(config.tenantId, "secure-app", "org");

        expect(refreshed).toHaveLength(1);
        expect(refreshed[0]?.get("resource")).toBe(server.url);
        expect(refreshed[0]?.get("scope")).toBeNull();
        expect(second?.sealed).not.toBe(first?.sealed);
        expect(second?.status).toBe("connected");
    });

    it("실물 턴은 토큰이 10분보다 적게 남았으면 턴 앞에 갱신해, 모델 경로의 헤더와 화면 경로가 새 토큰을 쓴다", async () =>
    {
        const server = await serve({ tokenTtlSec: 300 });

        await connect();

        const turn = await appTurn([{ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }], "s1", context(), config);
        const header = turn.servers["secure-app"]?.headers?.Authorization;

        expect(server.records.token.filter((form) => form.get("grant_type") === "refresh_token")).toHaveLength(1);
        expect(header).toMatch(/^Bearer at_/);
        expect(lastAuthorization(server)).toBe(header);
    });

    it("갱신이 함께 불려도 인가 서버에는 한 번만 간다(실행하는 갱신 토큰을 두 번 내밀지 않는다)", async () =>
    {
        const server = await serve({ tokenTtlSec: 30 });

        await connect();

        const manifest = { id: "secure-app", name: "x", server: { url: server.url }, permissions: [] };
        const both = await Promise.all([bearerFor(manifest, config), bearerFor(manifest, config)]);

        expect(both.map((bearer) => bearer.kind)).toEqual(["token", "token"]);
        expect(server.records.token.filter((form) => form.get("grant_type") === "refresh_token")).toHaveLength(1);
    });

    it("갱신은 DB 의 잠금 안에서 하고, 잠금을 기다린 쪽은 다른 쪽(다른 서버)이 갱신한 토큰을 다시 읽어 써서 실행하는 갱신 토큰을 두 번 내밀지 않는다", async () =>
    {
        const server = await serve();

        await connect();

        const before = await config.store.getAppCredential(config.tenantId, "secure-app", "org");
        const locks: Array<string> = [];
        const shared = config.store;
        // ⚠ 서버 둘이 한 DB 를 함께 쓰는 것을 흉내 낸다. 프로세스 안의 상태는 없고 둘을 나누는 것은 DB 의 잠금뿐이다
        const serverOf = (name: string): KernelConfig => ({
            ...config,
            store: {
                ...shared,
                lockAppCredential: async (tenantId, appId, holder, work) =>
                {
                    locks.push(name);

                    return shared.lockAppCredential(tenantId, appId, holder, work);
                },
            },
        });
        const [serverA, serverB] = [serverOf("a"), serverOf("b")];
        const manifest = { id: "secure-app", name: "x", server: { url: server.url }, permissions: [] };
        const [a, b] = await Promise.all([bearerFor(manifest, serverA, { force: true }), bearerFor(manifest, serverB, { force: true })]);
        const after = await config.store.getAppCredential(config.tenantId, "secure-app", "org");

        expect(locks.sort()).toEqual(["a", "b"]);
        expect(server.records.token.filter((form) => form.get("grant_type") === "refresh_token")).toHaveLength(1);
        expect(a).toEqual(b);
        expect(a.kind).toBe("token");
        expect(after).toMatchObject({ status: "connected" });
        expect(after?.sealed).not.toBe(before?.sealed);
    });

    it("잠금을 얻지 못하면(다른 서버가 오래 붙잡음) 끝나지 않은 토큰은 그대로 쓰고, DB 가 다른 이유로 실패하면 잠시 쓸 수 없다고 답하며, 둘 다 연결 상태를 바꾸지 않는다", async () =>
    {
        const server = await serve({ tokenTtlSec: 30 });

        await connect();

        // ⚠ Postgres 의 `lock_timeout` 은 SQLSTATE 55P03 이다
        const failing = (error: Error): KernelConfig => ({ ...config, store: { ...config.store, lockAppCredential: async () => Promise.reject(error) } });
        const manifest = { id: "secure-app", name: "x", server: { url: server.url }, permissions: [] };

        expect((await bearerFor(manifest, failing(Object.assign(new Error("canceling statement due to lock timeout"), { code: "55P03" })))).kind).toBe("token");
        expect((await bearerFor(manifest, failing(new Error("connection terminated")))).kind).toBe("unavailable");
        expect(server.records.token.filter((form) => form.get("grant_type") === "refresh_token")).toHaveLength(0);
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toMatchObject({ status: "connected" });
    });

    it("서버가 401 로 토큰을 거절하면 한 번 갱신해 다시 호출한다", async () =>
    {
        const server = await serve();

        await connect();
        server.expireAll();

        expect((await callAppTool("secure-app", "list_cards", {}, {}, config)).ok).toBe(true);
        expect(server.records.token.filter((form) => form.get("grant_type") === "refresh_token")).toHaveLength(1);
        expect(server.records.calls).toEqual(["list_cards"]);
    });

    it("인가 서버가 갱신을 거절하면(철회) 다시 연결해야 한다로 적고, 그 앱은 모델 경로에 넘기지 않는다", async () =>
    {
        const server = await serve({ tokenTtlSec: 30 });

        await connect();
        server.revokeAll();

        const manifest = { id: "secure-app", name: "x", server: { url: server.url }, permissions: [] };

        expect(await callAppTool("secure-app", "list_cards", {}, {}, config)).toEqual({ ok: false, reason: "needs-reconnect" });
        expect(await appConnection(manifest, "org", config)).toMatchObject({ state: "needs-reconnect", reason: "revoked" });
        expect((await appTurn([manifest], "s1", context(), config)).servers).toEqual({});
    });

    it("전송의 403 insufficient_scope 는 그 도구만 막고 연결은 연결됨 그대로이며 같은 연결의 다른 도구는 그대로 호출된다", async () =>
    {
        const server = await serve({ grantScope: "cards.read" });

        await connect();

        expect(await callAppTool("secure-app", "add_card", {}, {}, config)).toEqual({ ok: false, reason: "insufficient-scope" });
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toMatchObject({ status: "connected", scope: "cards.read", missingScope: "cards.write", blockedTools: [{ tool: "add_card", scope: "cards.write" }] });
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).not.toHaveProperty("reason");
        expect((await callAppTool("secure-app", "list_cards", {}, {}, config)).ok).toBe(true);

        const sent = server.records.mcp.filter((record) => record.method === "tools/call").length;

        // ⚠ 막힌 도구는 다시 호출하면 앱에 보내지 않는다
        expect(await callAppTool("secure-app", "add_card", {}, {}, config)).toEqual({ ok: false, reason: "insufficient-scope" });
        expect(server.records.mcp.filter((record) => record.method === "tools/call")).toHaveLength(sent);
        expect(await appConnection({ id: "secure-app", name: "x", server: { url: server.url }, permissions: [] }, "org", config)).toMatchObject({ state: "connected", missingScope: "cards.write", blockedTools: ["add_card"] });
    });

    it("권한 더 받기는 받은 범위와 모자란 범위를 합쳐 다시 인가하고, 범위를 받으면 모자란 범위와 막힌 도구를 삭제해 막힌 도구가 다시 호출된다", async () =>
    {
        const server = await serve({ grantScope: "cards.read" });

        await connect();
        await callAppTool("secure-app", "add_card", {}, {}, config);

        delete server.options.grantScope;

        const again = await connect();
        const scopes = (server.records.authorize.at(-1)?.get("scope") ?? "").split(" ");
        const credential = await config.store.getAppCredential(config.tenantId, "secure-app", "org");

        expect(again.ok).toBe(true);
        expect(scopes).toEqual(expect.arrayContaining(["cards.read", "cards.write"]));
        expect(credential).toMatchObject({ status: "connected" });
        expect(credential).not.toHaveProperty("missingScope");
        expect(credential).not.toHaveProperty("blockedTools");
        expect((await callAppTool("secure-app", "add_card", {}, {}, config)).ok).toBe(true);
    });

    it("갱신은 막힌 도구를 풀지 않는다(범위가 그대로다)", async () =>
    {
        await serve({ grantScope: "cards.read" });
        await connect();
        await callAppTool("secure-app", "add_card", {}, {}, config);

        expect((await bearerFor({ id: "secure-app", name: "x", server: { url: app?.url ?? "" }, permissions: [] }, config, { force: true })).kind).toBe("token");
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toMatchObject({ status: "connected", blockedTools: [{ tool: "add_card", scope: "cards.write" }] });
    });

    it("앱의 서버 주소가 토큰의 자원 밖으로 바뀌면 그 주소에 토큰을 보내지 않고 다시 연결해야 한다", async () =>
    {
        const server = await serve();

        await connect();

        const sent = server.records.mcp.length;

        await installApp({ id: "secure-app", name: "옮긴 앱", server: { url: `${server.base}/moved/mcp` }, permissions: [] }, config);

        expect(await callAppTool("secure-app", "list_cards", {}, {}, config)).toEqual({ ok: false, reason: "needs-reconnect" });
        expect(server.records.mcp.slice(sent).every((request) => request.authorization === undefined)).toBe(true);
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toMatchObject({ status: "needs-reconnect", reason: "server-changed" });
    });

    it("키를 교체하면(지난 키는 KERNEL_VAULT_KEY_PREVIOUS) 지난 키로 봉인한 토큰도 쓰고, 다음에 갱신할 때 지금 키로 다시 봉인하며, 지난 키를 빼면 풀지 못해 다시 연결해야 한다", async () =>
    {
        const server = await serve();
        const next = Buffer.alloc(32, 11);
        const manifest = { id: "secure-app", name: "x", server: { url: server.url }, permissions: [] };

        await connect();

        try
        {
            process.env.KERNEL_VAULT_KEY = next.toString("base64");
            process.env.KERNEL_VAULT_KEY_PREVIOUS = TEST_KEY;

            const old = (await config.store.getAppCredential(config.tenantId, "secure-app", "org"))?.sealed ?? "";

            expect(keyIdOf(old)).toBe(keyId(Buffer.from(TEST_KEY, "base64")));
            expect((await callAppTool("secure-app", "list_cards", {}, {}, config)).ok).toBe(true);
            expect((await bearerFor(manifest, config, { force: true })).kind).toBe("token");
            expect(keyIdOf((await config.store.getAppCredential(config.tenantId, "secure-app", "org"))?.sealed ?? "")).toBe(keyId(next));

            await config.store.saveAppCredential(config.tenantId, { appId: "secure-app", holder: "org", status: "connected", issuer: "x", clientId: "c", resource: server.url, sealed: old, now: new Date().toISOString() });
            delete process.env.KERNEL_VAULT_KEY_PREVIOUS;

            expect(await bearerFor(manifest, config)).toEqual({ kind: "reconnect", reason: "unreadable" });
        }
        finally
        {
            process.env.KERNEL_VAULT_KEY = TEST_KEY;
            delete process.env.KERNEL_VAULT_KEY_PREVIOUS;
        }
    });

    it("연결 끊기는 인가 서버에 갱신 토큰의 철회를 알리고 금고의 줄을 삭제한다", async () =>
    {
        const server = await serve();

        await connect();

        expect(await disconnectApp("secure-app", "org", config)).toBe("disconnected");
        expect(server.records.revoke).toHaveLength(1);
        expect(server.records.revoke[0]?.get("token")).toMatch(/^rt_/);
        expect(server.records.revoke[0]?.get("token_type_hint")).toBe("refresh_token");
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", "org")).toBeUndefined();
        expect(await disconnectApp("secure-app", "org", config)).toBe("absent");
        expect(await callAppTool("secure-app", "list_cards", {}, {}, config)).toEqual({ ok: false, reason: "auth-required" });
    });
});
