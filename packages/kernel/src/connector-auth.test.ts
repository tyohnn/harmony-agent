import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { installApp } from "./apps";
import { kernelFor, localConfig, systemKernel, type KernelConfig } from "./config";
import { connectorCallbackUrl, connectorConnectionView, consoleUrl, disconnectConnector, finishConnectorConnect, startConnectorConnect, type ConnectorConnectFinish } from "./connector-auth";
import { registerConnector, rescanConnector, savePublisherProfile } from "./connectors";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";

/**
 * 콘솔에서 개발자가 제 커넥터의 지켜지는 MCP 서버에 맺는 OAuth 연결(B2). 시험 앱 서버(`testing/oauth-app.ts`)가 MCP 서버 · 보호 자원 메타데이터 ·
 * 인가 서버를 함께 맡고, 개발자의 브라우저는 인가 주소를 넘겨주기 없이 호출하고 `Location` 의 콜백을 그대로 커널에 넘기는 것으로 흉내 낸다.
 *
 * ⚠ 금고의 키는 고정한 시험 키다. 콘솔의 바깥 주소(`OS_CONSOLE_URL`)는 루프백 http 다.
 */
const TEST_KEY = Buffer.alloc(32, 5).toString("base64");
const CONSOLE = "http://127.0.0.1:3830";
const saved = { key: process.env.KERNEL_VAULT_KEY, console: process.env.OS_CONSOLE_URL };
let root = "";
let base: KernelConfig;
let config: KernelConfig;
let app: OAuthApp | undefined;

const person = (name: string, shared: KernelConfig): KernelConfig =>
    kernelFor(shared.tenantId, { kind: "person", userId: crypto.randomUUID(), role: "owner", name }, shared);

/** 프로필을 만들고 시험 앱 서버를 커넥터로 등록한 개발자 */
const developer = async (options: Parameters<typeof startOAuthApp>[0] = {}): Promise<{ readonly server: OAuthApp; readonly connectorId: string }> =>
{
    app = await startOAuthApp(options);
    await savePublisherProfile({ displayName: "임팩터스" }, config);

    const registered = await registerConnector({ url: app.url, name: "지켜지는 카드", slug: `secure-${crypto.randomUUID().slice(0, 6)}` }, config);

    return { server: app, connectorId: registered.ok ? registered.connector.id : "" };
};

/** 「연결하기」부터 콜백까지 */
const connect = async (connectorId: string, as: KernelConfig = config, tamper: (params: URLSearchParams) => void = () => undefined): Promise<ConnectorConnectFinish> =>
{
    const started = await startConnectorConnect(connectorId, { returnTo: "/versions/v1/submit" }, as);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    const params = new URL((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "").searchParams;

    tamper(params);

    return finishConnectorConnect(connectorId, Object.fromEntries(params), as);
};

const ownerOf = async (as: KernelConfig): Promise<string> => (await as.store.publisherOfUser(as.principal.kind === "person" ? as.principal.userId : ""))?.id ?? "";

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-connector-auth-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    process.env.OS_CONSOLE_URL = CONSOLE;
    base = localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root);
});

beforeEach(() =>
{
    config = { ...base, store: memoryStore() };
});

afterEach(async () =>
{
    await app?.close();
    app = undefined;
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_VAULT_KEY", saved.key], ["OS_CONSOLE_URL", saved.console]] as const)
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

describe("커넥터의 연결 맺기", () =>
{
    it("연결을 시작하면 콘솔의 콜백으로 동적 등록하고 PKCE · state · resource 를 실은 인가 주소를 돌려주며, 흐름은 봉인해 둔다", async () =>
    {
        const { server, connectorId } = await developer();
        const started = await startConnectorConnect(connectorId, {}, config);
        const url = new URL(started.ok ? started.authorizationUrl : "http://x");
        const callback = `${CONSOLE}/api/dev/connectors/${connectorId}/oauth/callback`;

        expect(connectorCallbackUrl(connectorId)).toBe(callback);
        expect(url.origin + url.pathname).toBe(`${server.base}/as/authorize`);
        expect(url.searchParams.get("code_challenge_method")).toBe("S256");
        expect(url.searchParams.get("resource")).toBe(server.url);
        expect(url.searchParams.get("redirect_uri")).toBe(callback);
        expect(server.records.register).toEqual([expect.objectContaining({ redirect_uris: [callback] })]);
        expect(await config.store.getConnectorConnection(connectorId, await ownerOf(config))).toMatchObject({ status: "pending", pending: expect.stringMatching(/^v1\./) });
    });

    it("다시 연결하면 지난번 동적 등록의 번호를 다시 쓰지 않고 새로 등록한다(인가 서버가 그 번호를 잊었어도 다시 맺어진다)", async () =>
    {
        const { server, connectorId } = await developer();

        await connect(connectorId);
        await connect(connectorId);

        const [first, second] = server.records.authorize.map((params) => params.get("client_id"));

        expect(server.records.register).toHaveLength(2);
        expect(second).not.toBe(first);
    });

    it("콘솔의 주소는 OS_CONSOLE_URL 이고, 프로덕션에서 비었으면 로컬 주소로 떨어지지 않아 콜백 주소가 없다", () =>
    {
        expect(consoleUrl({ OS_CONSOLE_URL: "https://console.example.com/" })).toBe("https://console.example.com");
        expect(consoleUrl({})).toBe("http://127.0.0.1:3830");
        expect(connectorCallbackUrl("conn_x", { NODE_ENV: "production" })).toBeUndefined();
    });

    it("커넥터의 주인만 연결을 시작하고, 남의 커넥터 · 운영 커넥터 · 없는 커넥터 · 지켜지지 않는 서버는 거절한다", async () =>
    {
        const { connectorId } = await developer();
        const stranger = person("남", config);

        await savePublisherProfile({ displayName: "남" }, stranger);

        expect(await startConnectorConnect(connectorId, {}, stranger)).toEqual({ ok: false, reason: "forbidden" });
        expect(await startConnectorConnect("conn_notion", {}, config)).toMatchObject({ ok: false });
        expect(await startConnectorConnect("conn_none", {}, config)).toEqual({ ok: false, reason: "missing" });

        const open = await startOAuthApp({ mixed: true });
        const registered = await registerConnector({ url: open.url, name: "열린 서버", slug: `open-${crypto.randomUUID().slice(0, 6)}` }, config);

        expect(await startConnectorConnect(registered.ok ? registered.connector.id : "", {}, config)).toEqual({ ok: false, reason: "unprotected" });
        await open.close();
    });

    it("콜백의 state 가 다르면 흐름을 삭제하지 않고 거절하며, 10분이 지난 흐름은 삭제한다", async () =>
    {
        const { connectorId } = await developer();
        const publisherId = await ownerOf(config);
        const started = await startConnectorConnect(connectorId, {}, config);
        const params = new URL((await fetch(started.ok ? started.authorizationUrl : "", { redirect: "manual" })).headers.get("location") ?? "").searchParams;

        expect(await finishConnectorConnect(connectorId, { ...Object.fromEntries(params), state: "다른 state" }, config)).toMatchObject({ ok: false, reason: "state" });
        expect((await config.store.getConnectorConnection(connectorId, publisherId))?.pending).toBeDefined();

        expect(await finishConnectorConnect(connectorId, Object.fromEntries(params), config, new Date(Date.now() + 11 * 60 * 1000))).toMatchObject({ ok: false, reason: "expired-flow" });
        expect(await config.store.getConnectorConnection(connectorId, publisherId)).toBeUndefined();
    });

    it("콜백이 맞으면 코드를 토큰으로 바꿔 봉인하고, 다시 스캔하면 그 토큰으로 도구를 읽는다", async () =>
    {
        const { server, connectorId } = await developer();

        expect((await config.store.latestConnectorScan(connectorId))).toMatchObject({ auth: "oauth", listed: false, tools: [] });
        expect(await connect(connectorId)).toEqual({ ok: true, returnTo: "/versions/v1/submit" });

        const connection = await config.store.getConnectorConnection(connectorId, await ownerOf(config));
        const scan = await rescanConnector(connectorId, config);

        expect(connection).toMatchObject({ status: "connected", issuer: server.issuer, resource: server.url, sealed: expect.stringMatching(/^v1\./) });
        expect(connection?.pending).toBeUndefined();
        expect(JSON.stringify(connection)).not.toMatch(/(?<![A-Za-z0-9_-])(?:at|rt)_[0-9a-f]{24}(?![0-9a-f])/);
        expect(scan).toMatchObject({ auth: "oauth", listed: true });
        expect(scan?.tools.map((tool) => tool.name)).toContain("list_cards");
        expect(server.records.mcp.at(-1)?.authorization).toMatch(/^Bearer at_/);
    });

    it("조직이 같은 번호로 다른 주소의 앱을 설치해 두어도 개발자의 토큰은 커넥터에 등록한 주소로만 나간다", async () =>
    {
        const { server, connectorId } = await developer();
        const other = await startOAuthApp();
        const connector = (await config.store.getConnector(connectorId))!;

        await connect(connectorId);
        await installApp({ id: connector.slug, name: "같은 번호의 사설 앱", server: { url: other.url }, permissions: [] }, config);

        expect(await rescanConnector(connectorId, config)).toMatchObject({ listed: true });
        expect(server.records.mcp.at(-1)?.authorization).toMatch(/^Bearer at_/);
        expect(other.records.mcp.filter((call) => call.authorization !== undefined)).toEqual([]);
        await other.close();
    });

    it("사람 없이 실행되는 다시 스캔(시스템의 설정)도 커넥터 주인의 연결로 도구를 읽는다", async () =>
    {
        const { connectorId } = await developer();

        await connect(connectorId);

        expect(await rescanConnector(connectorId, systemKernel(config.tenantId, "app-store", config))).toMatchObject({ listed: true });
    });
});

describe("커넥터의 연결 쓰기", () =>
{
    it("끝나 가는 토큰은 잠금 안에서 갱신하고, 갱신이 거절되면 「다시 연결」로 적고 스캔은 도구를 읽지 못한 채 남는다", async () =>
    {
        const { server, connectorId } = await developer({ tokenTtlSec: 120 });
        const publisherId = await ownerOf(config);

        await connect(connectorId);
        await rescanConnector(connectorId, config, new Date(Date.now() + 90_000));

        expect(server.records.token.at(-1)?.get("grant_type")).toBe("refresh_token");
        expect((await config.store.getConnectorConnection(connectorId, publisherId))?.status).toBe("connected");

        server.revokeAll();

        const scan = await rescanConnector(connectorId, config, new Date(Date.now() + 200_000));

        expect(await config.store.getConnectorConnection(connectorId, publisherId)).toMatchObject({ status: "needs-reconnect", reason: "revoked" });
        expect(scan).toMatchObject({ listed: false, tools: [] });
        expect(await connectorConnectionView((await config.store.getConnector(connectorId))!, publisherId, config)).toMatchObject({ status: "needs-reconnect" });
    });

    it("두 프로필: 남의 커넥터의 연결 상태는 보이지 않고, 남은 그 연결을 끊지 못한다", async () =>
    {
        const { connectorId } = await developer();
        const stranger = person("남", config);

        await savePublisherProfile({ displayName: "남" }, stranger);
        await connect(connectorId);

        const connector = (await config.store.getConnector(connectorId))!;

        expect(await connectorConnectionView(connector, await ownerOf(stranger), config)).toMatchObject({ status: "none" });
        expect(await connectorConnectionView(connector, await ownerOf(config), config)).toMatchObject({ status: "connected" });
        expect(await disconnectConnector(connectorId, stranger)).toBe("forbidden");
    });

    it("연결을 끊으면 인가 서버에 철회를 알리고 줄을 삭제하며, 다음 스캔은 다시 토큰 없이 두드린다", async () =>
    {
        const { server, connectorId } = await developer();

        await connect(connectorId);

        expect(await disconnectConnector(connectorId, config)).toBe("disconnected");
        expect(server.records.revoke).toHaveLength(1);
        expect(await config.store.getConnectorConnection(connectorId, await ownerOf(config))).toBeUndefined();
        expect(await disconnectConnector(connectorId, config)).toBe("absent");
        expect(await rescanConnector(connectorId, config)).toMatchObject({ listed: false });
    });
});
