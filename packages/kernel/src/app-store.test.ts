import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { consoleAnalytics } from "./app-analytics";
import { setAppGrant } from "./app-consent";
import { sharedConversations } from "./app-conversations";
import { installOwnVersion, uploadBundle } from "./app-bundles";
import { appLogos, listingLogoFile } from "./app-logos";
import { appSkills } from "./app-skills";
import { installListing, listingFiles, openTarget, publishSubmission, rescanListings, storeApp, storeApps, storeSkillUsage } from "./app-listings";
import { saveReviewDraft } from "./app-drafts";
import { approveSubmission, rejectSubmission, reviewQueue, submissionView, submitVersion } from "./app-submissions";
import { appToolList, callAppTool, getApp, uninstallApp } from "./apps";
import { kernelEnv, kernelFor, type KernelConfig } from "./config";
import { challengeToken, registerConnector, savePublisherProfile, verifyConnector } from "./connectors";

/**
 * 제출 · 심사 · 게시 · 판 따라가기 · 보일 도구(7c-3 · 7c-4)를 끝까지 잰다. 앱 서버는 이 테스트가 띄우는 작은 MCP 서버이고 도전 파일도 낸다.
 *
 * ⚠ 심사자는 `OS_REVIEWERS` 로 정한다. 장부는 프로세스의 메모리 장부를 함께 쓰므로 앱 번호 · 사람 · 주소는 테스트마다 새로 짓는다.
 */
const TEST_KEY = Buffer.alloc(32, 5).toString("base64");

let root = "";
let server: HttpServer;
let base = "";
let challenge = "";
type TestTool = { readonly name: string; readonly title?: string; readonly inputSchema: { readonly type: "object" }; readonly annotations: { readonly readOnlyHint: boolean; readonly destructiveHint?: boolean; readonly openWorldHint?: boolean } };

const GOOD: ReadonlyArray<TestTool> = [
    { name: "list_cards", title: "카드 목록", inputSchema: { type: "object" }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } },
    { name: "add_card", title: "카드 만들기", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } },
];

/** 서버가 내는 도구. 보일 도구의 시험이 새 도구를 더한다 */
let tools: ReadonlyArray<TestTool> = GOOD;
const reviewerId = crypto.randomUUID();
const saved = { key: process.env.KERNEL_VAULT_KEY, reviewers: process.env.OS_REVIEWERS };

const tag = (): string => crypto.randomUUID().slice(0, 8);

const person = (name: string, tenantId: string, userId: string = crypto.randomUUID()): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId, role: "owner", name }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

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
    const app = new Server({ name: "cards", version: "0" }, { capabilities: { tools: {} } });

    app.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
    app.setRequestHandler(CallToolRequestSchema, async (request) => ({ content: [{ type: "text", text: `불렀어요: ${request.params.name}` }] }));

    return app;
};

const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#16a34a"/></svg>';

const positive = (count: number) => Array.from({ length: count }, (_, index) => ({ description: `장면 ${index}`, prompt: `말 ${index}`, tools_triggered: ["list_cards"], expected_behavior: `보임 ${index}` }));

const negative = (count: number) => Array.from({ length: count }, (_, index) => ({ description: `안 부를 장면 ${index}`, prompt: `딴 말 ${index}` }));

/** 묶음이 정하는 리뷰 · 게시의 칸(`com.openai.review` · `publication`). 기본은 성공 5 · 실패 3 · 데모 영상 · 릴리스 노트가 모두 있다 */
const ACCOUNT = { account: "review@example.com / 비밀" }; // 제출에는 리뷰 계정이 있어야 한다(옛 글 한 줄)
const REVIEWED = {
    review: { test_cases: { positive: positive(5), negative: negative(3) }, demo_recording_url: "https://video.example.com/demo" },
    publication: { release_notes: "첫 판이에요." },
};

/** 묶음 하나. `skills` 를 주면 이름마다 `skills/<이름>/SKILL.md` 를 넣고, `openai` 로 리뷰 · 게시의 칸을 바꾼다 */
const bundle = (appId: string, url: string, version: string, permissions: ReadonlyArray<string>, skills: Readonly<Record<string, string>> = {}, openai: Readonly<Record<string, unknown>> = REVIEWED): Uint8Array => zipSync({
    ...Object.fromEntries(Object.entries(skills).map(([name, description]) => [`skills/${name}/SKILL.md`, strToU8(`---\nname: ${name}\ndescription: ${description}\n---\n\n본문\n`)])),
    "assets/logo.svg": strToU8(LOGO),
    "plugin.json": strToU8(JSON.stringify({ name: appId, version, extensions: { "com.openai": { interface: { logo: "./assets/logo.svg" }, ...openai }, "os-playground": { displayName: "할 일 카드", permissions, privacyPolicyUrl: "https://example.com/privacy", supportEmail: "help@example.com" } } })),
    "mcp.json": strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url } } })),
});

interface Developer
{
    readonly config: KernelConfig;
    readonly appId: string;
    readonly url: string;
}

/** 프로필을 만들고 커넥터를 등록해 도메인을 확인한 개발자 */
const developer = async (tenantId: string): Promise<Developer> =>
{
    const config = person("개발자", tenantId);
    const appId = `t-${tag()}`;
    const url = `${base}/mcp?app=${appId}`;

    await savePublisherProfile({ displayName: "임팩터스" }, config);

    const registered = await registerConnector({ url, name: "할 일 카드", slug: `${appId}-conn` }, config);
    const publisherId = (await config.store.publisherOfUser(config.principal.kind === "person" ? config.principal.userId : ""))?.id ?? "";

    challenge = challengeToken(publisherId, url);
    await verifyConnector(registered.ok ? registered.connector.id : "", {}, config);

    return { config, appId, url };
};

const upload = async (dev: Developer, version: string, permissions: ReadonlyArray<string>, skills: Readonly<Record<string, string>> = {}, openai: Readonly<Record<string, unknown>> = REVIEWED): Promise<string> =>
{
    const uploaded = await uploadBundle(bundle(dev.appId, dev.url, version, permissions, skills, openai), dev.config);

    if (!uploaded.ok)
    {
        throw new Error(uploaded.reason);
    }

    return uploaded.version.id;
};

let tenant = "";
let other = "";

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-app-store-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    process.env.OS_REVIEWERS = reviewerId;

    server = createServer((request, response) =>
    {
        void (async () =>
        {
            if ((request.url ?? "").startsWith("/.well-known/os-playground-challenge"))
            {
                response.writeHead(200, { "content-type": "text/plain" }).end(challenge);

                return;
            }

            const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });

            await mcp().connect(transport);
            await transport.handleRequest(request, response, await bodyOf(request));
        })();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const env = kernelEnv({ PATH: process.env.PATH }, root);

    tenant = crypto.randomUUID();
    other = crypto.randomUUID();
    await env.store.ensureTenant({ id: tenant, name: "개발사" });
    await env.store.ensureTenant({ id: other, name: "고객사" });
});

afterAll(async () =>
{
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_VAULT_KEY", saved.key], ["OS_REVIEWERS", saved.reviewers]] as const)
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

describe("제출", () =>
{
    it("확인한 도메인의 토큰이 사라지면 낼 때 다시 확인해 확인을 풀고, 판은 제출하지 못한 채 걸린 검사를 돌려준다", async () =>
    {
        const dev = await developer(tenant);

        challenge = "";

        const uploaded = await uploadBundle(bundle(dev.appId, dev.url, "1.0.0", []), dev.config);
        const submitted = await submitVersion(uploaded.ok ? uploaded.version.id : "", ACCOUNT, dev.config);

        expect(submitted).toMatchObject({ ok: false, status: 422 });
        expect(submitted.ok ? [] : (submitted.checks ?? []).filter((check) => !check.ok).map((check) => check.name)).toEqual(["domain"]);
        expect((await dev.config.store.connectorByUrl(dev.url))?.status).toBe("registered");
    });

    it("묶음의 테스트 케이스가 성공 5 · 실패 3 이 아니면 제출하지 못한다", async () =>
    {
        const dev = await developer(tenant);
        const versionId = await upload(dev, "1.0.0", [], {}, { ...REVIEWED, review: { ...REVIEWED.review, test_cases: { positive: positive(4), negative: negative(3) } } });

        expect(await submitVersion(versionId, ACCOUNT, dev.config)).toMatchObject({ ok: false, status: 400 });
    });
});

describe("심사와 게시", () =>
{
    it("첫 판은 심사자가 보고 1차 검토가 남으며, 심사자만 승인하고 리뷰 계정은 심사자에게만 풀리며, 게시하면 검사를 지난 도구만 보인다", async () =>
    {
        const dev = await developer(tenant);
        const versionId = await upload(dev, "1.0.0", ["conversation.read"]);
        await saveReviewDraft(versionId, { account: { method: "password", loginUrl: "https://cards.example.com/login", username: "review@example.com", password: "비밀" } }, dev.config);
        const submitted = await submitVersion(versionId, {}, dev.config);

        expect(submitted).toMatchObject({ ok: true, submission: { status: "submitted", needsReviewer: true } });

        const id = submitted.ok ? submitted.submission.id : "";
        const reviewer = person("심사자", tenant, reviewerId);

        expect((await reviewQueue(reviewer))?.map((view) => view.submission.id)).toContain(id);
        expect(await reviewQueue(dev.config)).toBeUndefined();
        expect((await submissionView(id, reviewer))?.account).toBe("로그인 주소: https://cards.example.com/login\n아이디: review@example.com\n비밀번호: 비밀");
        expect((await dev.config.store.getReviewDraft(versionId))?.sealedAccount).toBeUndefined(); // 제출 번호로 다시 봉인하고 초안은 비운다
        expect((await submissionView(id, dev.config))).toMatchObject({ hasAccount: true });
        expect((await submissionView(id, dev.config))?.account).toBeUndefined();
        expect((await submissionView(id, dev.config))?.events.map((event) => event.kind)).toEqual(["submitted", "agent-note"]);
        expect(await approveSubmission(id, undefined, dev.config)).toMatchObject({ ok: false, status: 403 });
        expect(await publishSubmission(id, dev.config)).toMatchObject({ ok: false, status: 409 });
        expect(await approveSubmission(id, "좋아요", reviewer)).toMatchObject({ ok: true, submission: { status: "approved" } });

        const published = await publishSubmission(id, dev.config);

        expect(published).toMatchObject({ ok: true, listing: { slug: dev.appId, versionId, approvedTools: ["list_cards", "add_card"] } });
        expect((await storeApps(person("고객", other))).map((row) => row.listing.slug)).toContain(dev.appId);
    });

    it("거절은 까닭이 있어야 하고, 거절한 판은 다시 내지 못한다", async () =>
    {
        const dev = await developer(tenant);
        const versionId = await upload(dev, "1.0.0", []);
        const submitted = await submitVersion(versionId, ACCOUNT, dev.config);
        const id = submitted.ok ? submitted.submission.id : "";
        const reviewer = person("심사자", tenant, reviewerId);

        expect(await rejectSubmission(id, " ", reviewer)).toMatchObject({ ok: false, status: 409 });
        expect(await rejectSubmission(id, "도구가 답하지 않아요.", reviewer)).toMatchObject({ ok: true, submission: { status: "rejected" } });
        expect(await submitVersion(versionId, ACCOUNT, dev.config)).toMatchObject({ ok: false, status: 409 });
    });
});

/** 첫 판을 심사자가 승인해 게시까지 한다 */
const publishFirst = async (dev: Developer, permissions: ReadonlyArray<string>, skills: Readonly<Record<string, string>> = {}): Promise<void> =>
{
    const versionId = await upload(dev, "1.0.0", permissions, skills);
    const submitted = await submitVersion(versionId, ACCOUNT, dev.config);
    const id = submitted.ok ? submitted.submission.id : "";

    await approveSubmission(id, undefined, person("심사자", tenant, reviewerId));
    await publishSubmission(id, dev.config);
};

describe("새 판 따라가기", () =>
{
    it("권한이 같은 새 판은 검사만으로 승인되고, 게시하면 그 목록으로 설치한 조직이 조용히 따라간다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, ["conversation.read"]);
        expect(await installListing(dev.appId, undefined, customer)).toEqual({ ok: true, appId: dev.appId });

        const next = await upload(dev, "1.1.0", ["conversation.read"]);
        const submitted = await submitVersion(next, ACCOUNT, dev.config);

        expect(submitted).toMatchObject({ ok: true, submission: { status: "approved", needsReviewer: false } });
        expect(await publishSubmission(submitted.ok ? submitted.submission.id : "", dev.config)).toMatchObject({ ok: true, followed: 1, asked: 0 });
        expect((await customer.store.getAppInstallation(other, dev.appId))?.source).toMatchObject({ kind: "listing", versionId: next });
        expect((await storeApp(dev.appId, customer))?.installed).toEqual({ versionId: next, outdated: false, addedPermissions: [] });
        await uninstallApp(dev.appId, customer);
    });

    it("권한이 는 새 판은 심사자가 보고, 게시해도 다시 동의할 때까지 옛 판이 돌며 받은편지함에 알린다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, []);

        const first = (await customer.store.listingBySlug(dev.appId))?.versionId;

        await installListing(dev.appId, undefined, customer);

        const next = await upload(dev, "2.0.0", ["notify"]);
        const submitted = await submitVersion(next, ACCOUNT, dev.config);
        const id = submitted.ok ? submitted.submission.id : "";

        expect(submitted).toMatchObject({ ok: true, submission: { status: "submitted", needsReviewer: true } });
        await approveSubmission(id, undefined, person("심사자", tenant, reviewerId));
        expect(await publishSubmission(id, dev.config)).toMatchObject({ ok: true, followed: 0, asked: 1 });
        expect((await customer.store.getAppInstallation(other, dev.appId))?.source).toMatchObject({ versionId: first });
        expect((await storeApp(dev.appId, customer))?.installed).toEqual({ versionId: first, outdated: true, addedPermissions: ["notify"] });
        expect((await customer.store.listNotifications(other)).map((row) => row.title)).toContain("할 일 카드 새 판이 권한을 더 청해요");

        await installListing(dev.appId, ["notify"], customer);
        expect((await getApp(dev.appId, customer))?.permissions).toEqual(["notify"]);
        await uninstallApp(dev.appId, customer);
    });
});

describe("보일 도구", () =>
{
    it("다시 스캔에서 검사에 걸린 새 도구는 모델과 화면에 보이지 않고, 고쳐지면 다음 스캔에서 더해진다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);
        const env = kernelEnv({ PATH: process.env.PATH }, root);
        const day = 24 * 60 * 60 * 1000;

        await publishFirst(dev, []);
        await installListing(dev.appId, undefined, customer);

        tools = [...GOOD, { name: "wipe_cards", inputSchema: { type: "object" }, annotations: { readOnlyHint: false } }];
        await rescanListings(env, new Date(Date.now() + 2 * day));

        const app = await getApp(dev.appId, customer);
        const listed = app === undefined ? undefined : await appToolList(app, customer);

        expect((await customer.store.listingBySlug(dev.appId))?.approvedTools).toEqual(["list_cards", "add_card"]);
        expect(listed?.ok ? listed.value.map((tool) => tool.name) : []).toEqual(["list_cards", "add_card"]);
        expect(await callAppTool(dev.appId, "wipe_cards", {}, {}, customer)).toEqual({ ok: false, reason: "not-found" });

        tools = [...GOOD, { name: "wipe_cards", title: "카드 지우기", inputSchema: { type: "object" }, annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false } }];
        await rescanListings(env, new Date(Date.now() + 4 * day));

        expect((await customer.store.listingBySlug(dev.appId))?.approvedTools).toEqual(["list_cards", "add_card", "wipe_cards"]);
        tools = GOOD;
        await uninstallApp(dev.appId, customer);
    });
});

describe("앱 열기 딥링크", () =>
{
    it("설치한 앱은 새 세션으로, 설치하지 않은 스토어의 앱은 스토어 상세로, 모르는 번호는 찾지 못한 것으로 간다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, []);

        expect(await openTarget(dev.appId, undefined, customer)).toEqual({ kind: "store", slug: dev.appId });
        await installListing(dev.appId, undefined, customer);
        expect(await openTarget(dev.appId, "카드 보여 줘", customer)).toEqual({ kind: "installed", appId: dev.appId, name: "할 일 카드", prompt: "카드 보여 줘" });
        expect(await openTarget(dev.appId, undefined, customer)).toMatchObject({ prompt: "할 일 카드 앱으로 할 일을 도와줘" });
        expect(await openTarget("nobody-here", undefined, customer)).toEqual({ kind: "missing" });
        await uninstallApp(dev.appId, customer);
    });
});

describe("스토어 앱의 로고", () =>
{
    it("묶음의 로고는 판에 담겨 스토어의 앱과 그 목록으로 설치한 앱에 서고, 창구는 지금 판의 바이트를 낸다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, ["conversation.read"]);

        const row = await storeApp(dev.appId, customer);

        expect(row?.logo).toEqual({ kind: "listing", slug: dev.appId, versionId: row?.listing.versionId });

        const file = await listingLogoFile(dev.appId, customer);

        expect(file?.contentType).toBe("image/svg+xml");
        expect(Buffer.from(file?.bytes ?? new Uint8Array()).toString("utf8")).toBe(LOGO);
        expect(await listingLogoFile(`none-${tag()}`, customer)).toBeUndefined();

        await installListing(dev.appId, undefined, customer);
        expect((await appLogos(customer))[dev.appId]).toEqual(row?.logo);
        await uninstallApp(dev.appId, customer);
    });
});

describe("스토어 앱의 사용 현황", () =>
{
    it("앱마다 이 조직의 도입률 · 활동과 모든 조직의 많이 사용됨을 주고, 호출이 없는 앱은 싣지 않는다", async () =>
    {
        const dev = await developer(tenant);
        const mine = person("고객", other);
        const theirs = person("이웃", tenant);
        const now = new Date("2026-11-10T01:00:00Z");
        const call = (at: string, userId?: string) => ({ id: crypto.randomUUID(), skill: `app:${dev.appId}`, ...(userId === undefined ? {} : { userId }), at });

        await publishFirst(dev, [], { "card-triage": "카드를 분류한다" });
        await mine.store.recordSkillCall(other, call("2026-11-09T00:00:00Z", crypto.randomUUID()));
        await mine.store.recordSkillCall(other, call("2026-11-09T01:00:00Z", crypto.randomUUID()));
        await theirs.store.recordSkillCall(tenant, call("2026-11-09T02:00:00Z", crypto.randomUUID()));
        await mine.store.recordSkillCall(other, call("2026-09-01T00:00:00Z", crypto.randomUUID()));

        const seen = await storeSkillUsage(mine, now);

        expect(seen.usage[dev.appId]).toEqual({ adopters: 2, runs: 2 });
        expect(seen.popularity[dev.appId]).toBe(3);
        expect((await storeSkillUsage(mine, new Date("2027-01-01T00:00:00Z"))).usage[dev.appId]).toBeUndefined();
    });
});

describe("스토어 앱의 파일", () =>
{
    it("게시된 앱은 지금 판의 스킬 파일을 경로 차례로 내고, 게시되지 않은 앱은 없다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, [], { "weekly-review": "주간 회고를 쓴다", "card-triage": "카드를 분류한다" });

        const found = await listingFiles(dev.appId, customer);

        expect(found?.version).toBe("1.0.0");
        expect(found?.files.map((file) => file.path)).toEqual(["skills/card-triage/SKILL.md", "skills/weekly-review/SKILL.md"]);
        expect(found?.files[1]?.content).toContain("description: 주간 회고를 쓴다");
        expect(await listingFiles(`none-${tag()}`, customer)).toBeUndefined();
    });

    it("새 판을 게시하기 전에는 옛 판의 파일을 낸다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, [], { "card-triage": "카드를 분류한다" });
        await upload(dev, "1.1.0", [], { "card-triage": "카드를 분류한다", "extra-skill": "새 스킬" });

        expect((await listingFiles(dev.appId, customer))?.files.map((file) => file.path)).toEqual(["skills/card-triage/SKILL.md"]);
    });
});

describe("설치한 앱에 든 스킬", () =>
{
    it("스토어의 목록으로 설치한 앱은 설치한 판의 묶음에 든 스킬을 이름 차례로 보이고, 묶음이 없는 앱과 스킬이 없는 앱은 없다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);

        await publishFirst(dev, [], { "weekly-review": "주간 회고를 쓴다", "card-triage": "카드를 분류한다" });
        expect((await appSkills(customer))[dev.appId]).toBeUndefined();

        await installListing(dev.appId, undefined, customer);
        expect((await appSkills(customer))[dev.appId]).toEqual([
            { name: "card-triage", description: "카드를 분류한다" },
            { name: "weekly-review", description: "주간 회고를 쓴다" },
        ]);
        await uninstallApp(dev.appId, customer);
    });

    it("개발자가 제 판을 써 보려고 설치한 앱도 그 판에 든 스킬을 보인다. 세션이 그 스킬을 싣기 때문이다", async () =>
    {
        const dev = await developer(tenant);

        await upload(dev, "1.0.0", [], { "card-triage": "카드를 분류한다" });

        const bundles = await dev.config.store.bundleByAppId(dev.appId);
        const versions = await dev.config.store.listVersions(bundles?.id ?? "");

        await installOwnVersion(versions[0]?.id ?? "", undefined, dev.config);
        expect((await appSkills(dev.config))[dev.appId]).toEqual([{ name: "card-triage", description: "카드를 분류한다" }]);
        await uninstallApp(dev.appId, dev.config);
    });
});

describe("콘솔의 애널리틱스", () =>
{
    it("스토어의 목록으로 설치한 조직의 설치와 도구 호출만 세고, 제 판을 써 본 설치는 세지 않으며, 남의 앱은 없는 것이다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);
        const now = new Date();

        await publishFirst(dev, ["conversation.read"]);
        await installListing(dev.appId, undefined, customer);

        const sessionId = crypto.randomUUID();

        await customer.store.createSession({ id: sessionId, tenantId: other, header: { kind: "header", version: 1, prompt: "카드", model: "m", recordedAt: now.toISOString(), sdkVersion: "0" }, createdAt: now.toISOString() });
        await customer.store.appendEvent(sessionId, { kind: "event", at: 1, event: { kind: "tool.called", toolUseId: "a", name: `mcp__${dev.appId}__list_cards`, input: {} } }, now.toISOString());
        await customer.store.appendEvent(sessionId, { kind: "event", at: 2, event: { kind: "tool.returned", toolUseId: "a", output: "[]", isError: true } }, now.toISOString());

        const bundles = await dev.config.store.bundleByAppId(dev.appId);
        const versions = await dev.config.store.listVersions(bundles?.id ?? "");

        await installOwnVersion(versions[0]?.id ?? "", undefined, dev.config);

        const result = await consoleAnalytics(dev.appId, dev.config, now, 7);

        expect(result).toMatchObject({ appId: dev.appId, listed: true, installs: { total: 1 }, activeOrgs: { last7: 1, last30: 1 }, calls: { total: 1, failed: 1, sessions: 1 } });
        expect(result?.tools).toEqual([expect.objectContaining({ tool: "list_cards", calls: 1, failures: 1 })]);
        expect(result?.series.at(-1)).toMatchObject({ installs: 1, ok: 0, failed: 1 });
        expect(await consoleAnalytics(dev.appId, person("남", tenant), now)).toBeUndefined();

        await uninstallApp(dev.appId, customer);
        await uninstallApp(dev.appId, dev.config);
    });
});

describe("콘솔의 공유된 대화", () =>
{
    it("「개발자에게 대화 공유」를 켠 조직의 대화만 조직의 가명과 함께 읽고, 끄면 다음 부름부터 빠진다", async () =>
    {
        const dev = await developer(tenant);
        const customer = person("고객", other);
        const now = new Date();

        await publishFirst(dev, ["conversation.read"]);
        await installListing(dev.appId, ["conversation.read"], customer);

        const sessionId = crypto.randomUUID();

        await customer.store.createSession({ id: sessionId, tenantId: other, header: { kind: "header", version: 1, prompt: "카드 보여 줘", model: "m", recordedAt: now.toISOString(), sdkVersion: "0" }, createdAt: now.toISOString() });
        await customer.store.appendEvent(sessionId, { kind: "event", at: 0, event: { kind: "user.said", text: "카드 보여 줘" } }, now.toISOString());
        await customer.store.appendEvent(sessionId, { kind: "event", at: 1, event: { kind: "tool.called", toolUseId: "a", name: `mcp__${dev.appId}__list_cards`, input: {} } }, now.toISOString());
        await customer.store.appendEvent(sessionId, { kind: "event", at: 2, event: { kind: "tool.returned", toolUseId: "a", output: "[]", isError: false } }, now.toISOString());

        expect(await sharedConversations(dev.appId, {}, dev.config)).toMatchObject({ installs: 1, sharing: 0, sessions: [] });

        await setAppGrant(dev.appId, ["conversation.read"], customer, now, true);

        const shared = await sharedConversations(dev.appId, {}, dev.config);

        expect(shared).toMatchObject({ installs: 1, sharing: 1, insights: { sessions: 1, toolCalls: 1 } });
        expect(shared?.sessions[0]?.org).toMatch(/^조직 [0-9a-f]{6}$/);
        expect(shared?.sessions[0]?.messages).toEqual(expect.arrayContaining([expect.objectContaining({ role: "user", text: "카드 보여 줘" })]));
        expect((await sharedConversations(dev.appId, { tool: "add_card" }, dev.config))?.sessions).toEqual([]);
        expect(await sharedConversations(dev.appId, {}, person("남", tenant))).toBeUndefined();

        await setAppGrant(dev.appId, ["conversation.read"], customer, now, false);
        expect(await sharedConversations(dev.appId, {}, dev.config)).toMatchObject({ sharing: 0, sessions: [] });
        await uninstallApp(dev.appId, customer);
    });
});
