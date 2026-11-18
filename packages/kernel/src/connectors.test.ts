import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appConnection } from "./app-auth/connect";
import { appLogos } from "./app-logos";
import { bearerFor } from "./app-auth/credentials";
import { getApp, installApp, uninstallApp } from "./apps";
import { kernelEnv, kernelFor, LOCAL_OWNER, LOCAL_TENANT, LOCAL_USER, type KernelConfig } from "./config";
import { installConnector, platformClientSecret, renameConnection, storeConnector, storeConnectors } from "./connector-installs";
import { challengeToken, ensureCatalog, registerConnector, rescanConnector, savePublisherProfile, verifyConnector } from "./connectors";
import { sealLogin, sealRetiredKey } from "./testing/sealed-login";

/**
 * 커넥터 등록부와 기본 카탈로그(7c-1). 앱 서버는 이 테스트가 띄우는 작은 서버다. 지켜지지 않는 MCP 서버 · 401 을 주는 서버 · 도전 파일을 함께 낸다.
 *
 * ⚠ DB 는 프로세스의 메모리 DB 를 함께 쓴다. 전역 표라 테스트마다 사람 · 슬러그 · 주소를 새로 짓는다.
 */
const TEST_KEY = Buffer.alloc(32, 9).toString("base64");

let root = "";
let server: HttpServer;
let base = "";
let challenge = "";
const saved = { key: process.env.KERNEL_VAULT_KEY };

const tag = (): string => crypto.randomUUID().slice(0, 8);

const person = (name: string): KernelConfig =>
    kernelFor(LOCAL_TENANT.id, { kind: "person", userId: crypto.randomUUID(), role: "owner", name }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

const bodyOf = async (request: IncomingMessage): Promise<unknown> =>
{
    const chunks: Array<Buffer> = [];

    for await (const chunk of request)
    {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    }

    return chunks.length === 0 ? undefined : JSON.parse(Buffer.concat(chunks).toString("utf8"));
};

const mcp = (): Server =>
{
    const app = new Server({ name: "cards", version: "0" }, { capabilities: { tools: {}, extensions: { "io.modelcontextprotocol/events": {} } } });

    app.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
            { name: "list_cards", title: "카드 목록", inputSchema: { type: "object" }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false }, _meta: { ui: { resourceUri: "ui://cards/board.html" } } },
            { name: "add_card", inputSchema: { type: "object" }, annotations: { readOnlyHint: false } },
        ],
    }));

    return app;
};

const withProfile = async (config: KernelConfig): Promise<KernelConfig> =>
{
    await savePublisherProfile({ displayName: "개발자" }, config);

    return config;
};

/** 호출한 사람의 개발자 프로필 번호 */
const ownerOf = async (config: KernelConfig): Promise<string> => (await config.store.publisherOfUser(config.principal.kind === "person" ? config.principal.userId : ""))?.id ?? "";

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-connectors-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            const path = (request.url ?? "").split("?")[0] ?? "";

            if (path === "/.well-known/os-playground-challenge")
            {
                // 시험용: "!500" 이면 도전 주소가 잠깐 장애인 것처럼 답한다
                if (challenge === "!500")
                {
                    response.writeHead(500).end();
                    return;
                }

                response.writeHead(200, { "content-type": "text/plain" }).end(`${challenge}\n`);

                return;
            }

            if (path.startsWith("/protected/"))
            {
                response.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` }).end();

                return;
            }

            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

            await mcp().connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () =>
{
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });

    if (saved.key === undefined)
    {
        delete process.env.KERNEL_VAULT_KEY;
    }
    else
    {
        process.env.KERNEL_VAULT_KEY = saved.key;
    }
});

describe("기본 카탈로그", () =>
{
    it("카탈로그는 커널이 처음 읽을 때 한 번 넣고 다시 넣어도 같은 줄이며, 스토어의 커넥터 탭에 운영 커넥터로 선다", async () =>
    {
        const config = person("나");

        await ensureCatalog(config);
        await ensureCatalog(config);

        const notion = await config.store.getConnector("conn_notion");
        const rows = await storeConnectors(config);

        expect(notion).toMatchObject({ slug: "notion", owner: { kind: "platform" }, status: "verified", url: "https://mcp.notion.com/mcp" });
        expect(rows.filter((row) => row.connector.slug === "notion")).toHaveLength(1);
        expect(rows.find((row) => row.connector.slug === "notion")).toMatchObject({ installed: false, mine: false, methods: ["oauth"] });
    });
});

describe("개발자가 등록하는 커넥터", () =>
{
    it("개발자 프로필이 없으면 등록하지 못한다", async () =>
    {
        expect(await registerConnector({ url: `${base}/mcp`, name: "카드", slug: `c-${tag()}` }, person("프로필 없음"))).toMatchObject({ ok: false, status: 403 });
    });

    it("등록하면 바로 스캔해 도구 · 화면 프레임 · 이벤트를 적고, title 이나 힌트가 빠진 도구를 든다", async () =>
    {
        const config = await withProfile(person("개발자"));
        const slug = `c-${tag()}`;
        const registered = await registerConnector({ url: `${base}/mcp?r=${slug}`, name: "카드", slug }, config);

        expect(registered).toMatchObject({ ok: true, connector: { slug, status: "registered", auth: { type: "none" } }, scan: { reachable: true, auth: "none", listed: true, events: true } });

        if (registered.ok)
        {
            expect(registered.scan?.tools.map((tool) => [tool.name, tool.widget])).toEqual([["list_cards", true], ["add_card", false]]);
            expect(registered.scan?.issues).toEqual([
                { kind: "missing-title", tool: "add_card" },
                { kind: "missing-hint", tool: "add_card", hint: "destructiveHint" },
                { kind: "missing-hint", tool: "add_card", hint: "openWorldHint" },
            ]);
            expect((await storeConnectors(config)).find((row) => row.connector.slug === slug)).toMatchObject({ mine: true });
            expect(await storeConnector(slug, person("남"))).toBeUndefined();
        }
    });

    it("401 을 주는 서버는 인증이 OAuth 로 적히고 도구를 읽지 못한 채 등록된다", async () =>
    {
        const config = await withProfile(person("개발자"));
        const slug = `p-${tag()}`;

        expect(await registerConnector({ url: `${base}/protected/${slug}/mcp`, name: "지켜지는 서버", slug }, config))
            .toMatchObject({ ok: true, connector: { auth: { type: "oauth" } }, scan: { auth: "oauth", listed: false, tools: [] } });
    });

    it("같은 주소는 다시 등록하지 못하고, 남이 확인하지 않은 채 든 주소는 도메인을 확인하면 가져온다", async () =>
    {
        const first = await withProfile(person("먼저 온 이"));
        const second = await withProfile(person("주인"));
        const slug = `d-${tag()}`;
        const url = `${base}/mcp?d=${slug}`;
        const registered = await registerConnector({ url, name: "카드", slug }, first);
        const again = await registerConnector({ url, name: "카드", slug: `${slug}-2` }, second);

        expect(again).toMatchObject({ ok: false, status: 409, claimable: registered.ok ? registered.connector.id : "" });

        if (registered.ok)
        {
            const owner = await ownerOf(second);

            challenge = "다른 토큰";
            expect(await verifyConnector(registered.connector.id, {}, second)).toMatchObject({ ok: false, status: 422 });

            challenge = challengeToken(owner, url);
            expect(await verifyConnector(registered.connector.id, {}, second)).toMatchObject({ ok: true, connector: { status: "verified", owner: { kind: "publisher", publisherId: owner } } });
            expect(await verifyConnector(registered.connector.id, {}, first)).toMatchObject({ ok: false, status: 403 });
            expect(await verifyConnector("conn_notion", {}, second)).toMatchObject({ ok: false, status: 403 });
        }
    });

    it("도전 주소를 선택하면 그 origin 에서 토큰을 찾아 남기고 보내지 않으면 잇고 빈 글이면 삭제하며, 받지 않는 도전 주소는 422 다", async () =>
    {
        const config = await withProfile(person("도전 주소"));
        const slug = `b-${tag()}`;
        const url = `${base}/mcp?b=${slug}`;
        const registered = await registerConnector({ url, name: "카드", slug }, config);
        const id = registered.ok ? registered.connector.id : "";
        challenge = challengeToken(await ownerOf(config), url);
        expect(await verifyConnector(id, { base: "https://elsewhere.example.com" }, config)).toMatchObject({ ok: false, status: 422 });
        expect(await verifyConnector(id, { base: `${base}/ignored/path` }, config)).toMatchObject({ ok: true, connector: { challengeBase: base, status: "verified" } });
        expect((await verifyConnector(id, {}, config)).ok ? (await config.store.getConnector(id))?.challengeBase : "x").toBe(base);
        expect((await verifyConnector(id, { base: "" }, config)).ok ? (await config.store.getConnector(id))?.challengeBase : "x").toBeUndefined();
    });

    it("확인한 커넥터를 다시 스캔하면 도메인도 다시 확인해, 토큰이 그대로면 확인한 때를 고치고 지금 읽지 못하면 두며 없으면 registered 로 실행한다", async () =>
    {
        const config = await withProfile(person("다시 확인"));
        const slug = `r-${tag()}`;
        const url = `${base}/mcp?r=${slug}`;
        const registered = await registerConnector({ url, name: "카드", slug }, config);
        const owner = await ownerOf(config);
        const id = registered.ok ? registered.connector.id : "";

        const day = (n: number): string => `2026-11-0${n}T00:00:00.000Z`;
        const rescan = async (body: string, n: number) => ((challenge = body), await rescanConnector(id, config, new Date(day(n))), await config.store.getConnector(id));

        challenge = challengeToken(owner, url);
        await verifyConnector(id, {}, config, new Date(day(1)));
        expect(await rescan(challenge, 2)).toMatchObject({ status: "verified", verifiedAt: day(2) });
        expect(await rescan("!500", 3)).toMatchObject({ status: "verified", verifiedAt: day(2) });
        expect(await rescan("", 4)).toMatchObject({ status: "registered", verifiedAt: day(2) });
        expect(await rescan(challengeToken(owner, url), 5)).toMatchObject({ status: "verified", verifiedAt: day(5) });
    });

    it("두 프로필: 한 번 확인한 커넥터는 확인이 풀려도 같은 호스트에 토큰을 둔 남이 가져가지 못하고, 주인은 다시 확인한다", async () =>
    {
        const first = await withProfile(person("처음 확인한 이"));
        const second = await withProfile(person("같은 호스트의 남"));
        const slug = `o-${tag()}`;
        const url = `${base}/mcp?o=${slug}`;
        const registered = await registerConnector({ url, name: "카드", slug }, first);
        const id = registered.ok ? registered.connector.id : "";

        challenge = challengeToken(await ownerOf(first), url);
        await verifyConnector(id, {}, first);
        challenge = challengeToken(await ownerOf(second), url);
        await rescanConnector(id, first);

        expect((await first.store.getConnector(id))?.status).toBe("registered");
        expect(await verifyConnector(id, {}, second)).toMatchObject({ ok: false, status: 403 });
        challenge = challengeToken(await ownerOf(first), url);
        expect(await verifyConnector(id, {}, first)).toMatchObject({ ok: true, connector: { status: "verified", owner: { publisherId: await ownerOf(first) } } });
    });

    it("도메인 소유 확인의 토큰은 프로필마다 다르고, 끝의 슬래시가 다른 같은 주소에는 같다", () =>
    {
        expect(challengeToken("p1", "https://a.example.com/mcp")).toBe(challengeToken("p1", "https://A.example.com/mcp/"));
        expect(challengeToken("p1", "https://a.example.com/mcp")).not.toBe(challengeToken("p2", "https://a.example.com/mcp"));
    });
});

describe("커넥터를 조직에 설치하기", () =>
{
    it("커넥터를 설치하면 커넥터 출처의 스킬 없는 앱이 서고, 서버에 이벤트가 있으면 agent.wake 만 청한다", async () =>
    {
        const config = await withProfile(person("개발자"));
        const slug = `i-${tag()}`;

        await registerConnector({ url: `${base}/mcp?i=${slug}`, name: "카드", slug }, config);

        expect(await installConnector(slug, {}, config)).toEqual({ ok: true, appId: slug });
        expect(await getApp(slug, config)).toEqual({ id: slug, name: "카드", server: { url: `${base}/mcp?i=${slug}` }, permissions: ["agent.wake"] });
        expect((await config.store.getAppInstallation(config.tenantId, slug))?.source).toMatchObject({ kind: "connector" });
        expect((await storeConnector(slug, config))?.installed).toBe(true);
        await uninstallApp(slug, config);
    });

    it("같은 번호의 사설 앱이 있으면 덮지 않고 409 다", async () =>
    {
        const config = await withProfile(person("개발자"));
        const slug = `x-${tag()}`;

        await registerConnector({ url: `${base}/mcp?x=${slug}`, name: "카드", slug }, config);
        await installApp({ id: slug, name: "사설", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, config);

        expect(await installConnector(slug, {}, config)).toMatchObject({ ok: false, status: 409 });
        await uninstallApp(slug, config);
    });

    it("주소 프레임의 필수 칸을 채우지 않으면 설치하지 못하고, 채운 값은 설치 주소와 출처에 남는다", async () =>
    {
        const config = person("나");

        await ensureCatalog(config);

        expect(await installConnector("supabase", { values: { project_ref: "abc123", read_only: "" } }, config)).toEqual({ ok: true, appId: "supabase" });
        expect((await getApp("supabase", config))?.server.url).toBe("https://mcp.supabase.com/mcp?project_ref=abc123");
        expect((await config.store.getAppInstallation(config.tenantId, "supabase"))?.source).toEqual({ kind: "connector", connectorId: "conn_supabase", values: { project_ref: "abc123" } });
        await uninstallApp("supabase", config);
    });

    it("카탈로그 커넥터로 설치한 앱은 그 커넥터의 로고를 싣고, 사설 앱과 로고 없는 개발자 커넥터의 앱은 싣지 않는다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `x-${tag()}`;
        const own = `y-${tag()}`;

        await ensureCatalog(config);
        await installConnector("linear", {}, config);
        await registerConnector({ url: `${base}/mcp?x=${own}`, name: "카드", slug: own }, config);
        await installConnector(own, {}, config);
        await installApp({ id: slug, name: "사설", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, config);

        const logos = await appLogos(config);

        expect(logos["linear"]).toEqual({ kind: "file", path: "/connector-logos/linear.svg" });
        expect(logos[own]).toBeUndefined();
        expect(logos[slug]).toBeUndefined();

        for (const id of ["linear", own, slug])
        {
            await uninstallApp(id, config);
        }
    });
});

describe("같은 커넥터를 여러 계정으로 연결하기", () =>
{
    const owner = (): KernelConfig => kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

    it("같은 커넥터를 연결 이름을 달아 한 조직에 두 번 설치하면 둘째는 <슬러그>-<무작위 4자> 의 앱 번호로 따로 서고, 앱 이름에 연결 이름이 붙는다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `m-${tag()}`;

        await registerConnector({ url: `${base}/mcp?m=${slug}`, name: "카드", slug }, config);

        expect(await installConnector(slug, {}, config)).toEqual({ ok: true, appId: slug });

        const second = await installConnector(slug, { label: "베타 조직" }, config);
        const appId = second.ok ? second.appId : "";

        expect(appId).toMatch(new RegExp(`^${slug}-[a-z0-9]{4}$`));
        expect(await getApp(appId, config)).toMatchObject({ id: appId, name: "카드 · 베타 조직", server: { url: `${base}/mcp?m=${slug}` } });
        expect((await config.store.getAppInstallation(config.tenantId, appId))?.source).toMatchObject({ kind: "connector", label: "베타 조직" });
        expect(await getApp(slug, config)).toMatchObject({ id: slug, name: "카드" });
        await uninstallApp(slug, config);
        await uninstallApp(appId, config);
    });

    it("연결 이름을 비우면 지금처럼 슬러그가 앱 번호이고, 다시 설치하면 그 연결을 고친다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `n-${tag()}`;

        await registerConnector({ url: `${base}/mcp?n=${slug}`, name: "카드", slug }, config);
        await installConnector(slug, {}, config);

        expect(await installConnector(slug, {}, config)).toEqual({ ok: true, appId: slug });
        expect((await config.store.listAppInstallations(config.tenantId)).filter((row) => row.manifest.id.startsWith(slug))).toHaveLength(1);
        await uninstallApp(slug, config);
    });

    it("같은 연결 이름으로 다시 설치하면 409 로, 40자를 넘는 연결 이름은 400 으로 거절한다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `o-${tag()}`;

        await registerConnector({ url: `${base}/mcp?o=${slug}`, name: "카드", slug }, config);
        await installConnector(slug, { label: "회사" }, config);

        expect(await installConnector(slug, { label: " 회사 " }, config)).toMatchObject({ ok: false, status: 409 });
        expect(await installConnector(slug, { label: "가".repeat(41) }, config)).toMatchObject({ ok: false, status: 400 });
        await uninstallApp(slug, config);
    });

    it("두 연결의 로그인은 금고에 따로 봉인되고, 하나를 삭제해도 다른 하나는 남는다", async () =>
    {
        const config = owner();

        await ensureCatalog(config);
        await installConnector("linear", {}, config);

        const second = await installConnector("linear", { label: "개인" }, config);
        const appId = second.ok ? second.appId : "";
        const [company, personal] = await Promise.all([getApp("linear", config), getApp(appId, config)]);

        await sealLogin("linear", "lin_company", company?.server.url ?? "", config);
        await sealLogin(appId, "lin_personal", personal?.server.url ?? "", config);

        expect(company === undefined ? undefined : await bearerFor(company, config)).toEqual({ kind: "token", token: "lin_company" });
        expect(personal === undefined ? undefined : await bearerFor(personal, config)).toEqual({ kind: "token", token: "lin_personal" });

        await uninstallApp("linear", config);

        const left = await getApp(appId, config);

        expect(left === undefined ? undefined : await bearerFor(left, config)).toEqual({ kind: "token", token: "lin_personal" });
        await uninstallApp(appId, config);
    });

    it("스토어의 커넥터는 그 커넥터에서 온 연결을 설치한 차례로 모두 보인다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `q-${tag()}`;

        await registerConnector({ url: `${base}/mcp?q=${slug}`, name: "카드", slug }, config);
        await installConnector(slug, {}, config, new Date("2026-11-06T00:00:00.000Z"));

        const second = await installConnector(slug, { label: "베타" }, config, new Date("2026-11-06T00:01:00.000Z"));
        const appId = second.ok ? second.appId : "";

        expect(await storeConnector(slug, config)).toMatchObject({ installed: true, connections: [{ appId: slug }, { appId, label: "베타" }] });
        await uninstallApp(slug, config);
        await uninstallApp(appId, config);
    });

    it("연결 이름을 고치면 앱 이름과 출처의 이름이 바뀌고 앱 번호는 그대로다", async () =>
    {
        const config = await withProfile(person("나"));
        const slug = `r-${tag()}`;

        await registerConnector({ url: `${base}/mcp?r=${slug}`, name: "카드", slug }, config);
        await installConnector(slug, {}, config);

        expect(await renameConnection(slug, "회사", config)).toEqual({ ok: true });
        expect(await getApp(slug, config)).toMatchObject({ id: slug, name: "카드 · 회사" });
        expect((await config.store.getAppInstallation(config.tenantId, slug))?.source).toMatchObject({ label: "회사" });
        expect(await renameConnection(slug, "", config)).toMatchObject({ ok: false, status: 400 });
        expect(await renameConnection(`none-${tag()}`, "회사", config)).toMatchObject({ ok: false, status: 404 });
        await uninstallApp(slug, config);
    });
});

describe("커넥터의 연결은 로그인 하나다(2026-11-18)", () =>
{
    it("운영 카탈로그의 커넥터로 설치한 앱은 서버를 두드리지 않고 지켜지는 것으로 서며, 연결 방식은 로그인 하나다", async () =>
    {
        const config = kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

        await ensureCatalog(config);
        await uninstallApp("sentry", config);
        await installConnector("sentry", {}, config);
        const app = await getApp("sentry", config);

        expect(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config)).toMatchObject({ state: "not-connected", protected: true, methods: ["oauth"] });
        expect((await storeConnectors(config)).every((row) => row.methods.every((method) => method === "oauth"))).toBe(true);
        await uninstallApp("sentry", config);
    });

    it("키로 맺은 줄은 「다시 연결(key-retired)」이고 그 키를 Authorization 에 싣지 않으며, 연결하기는 로그인 하나다", async () =>
    {
        const config = kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));
        const slug = `k-${tag()}`;
        const url = `${base}/protected/${slug}/mcp`;

        await installApp({ id: slug, name: "키 앱", server: { url }, permissions: [] }, config);
        await sealRetiredKey(slug, "lin_api_123", url, config);

        const app = await getApp(slug, config);

        expect(app === undefined ? undefined : await bearerFor(app, config)).toEqual({ kind: "reconnect", reason: "key-retired" });
        expect(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config)).toMatchObject({ state: "needs-reconnect", reason: "key-retired", protected: true, methods: ["oauth"] });
        expect(JSON.stringify(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config))).not.toContain("lin_api_123");
        await uninstallApp(slug, config);
    });
});

describe("운영 커넥터의 클라이언트 비밀", () =>
{
    it("운영 커넥터로 설치한 앱만 서버의 환경 변수에서 비밀을 읽고, 개발자의 커넥터와 사설 앱은 읽지 못한다", async () =>
    {
        const config = await withProfile(person("나"));
        const env = { KERNEL_OAUTH_SECRET_LINEAR: "운영의 비밀" };
        const slug = `s-${tag()}`;

        await ensureCatalog(config);
        await installConnector("linear", {}, config);
        await registerConnector({ url: `${base}/mcp?s=${slug}`, name: "카드", slug }, config);
        await installConnector(slug, {}, config);

        expect(await platformClientSecret("linear", config, env)).toBe("운영의 비밀");
        expect(await platformClientSecret(slug, config, { ...env, [`KERNEL_OAUTH_SECRET_${slug.toUpperCase().replaceAll("-", "_")}`]: "남의 비밀" })).toBeUndefined();
        expect(await platformClientSecret("linear", config, {})).toBeUndefined();
        await uninstallApp("linear", config);
        await uninstallApp(slug, config);
    });
});
