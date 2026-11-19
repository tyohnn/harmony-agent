import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { agentHolder } from "@os-playground/apps";
import { blankConfig, memoryStore } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { checkAgentAccount } from "./app-auth/agent-tokens";
import { agentAccounts, forgetManagedAgentAccounts, registerAgent, unregisterAgent } from "./app-auth/agents";
import { finishAppConnect, startAppConnect } from "./app-auth/connect";
import { connectionsFor } from "./app-auth/connections";
import { removeApp } from "./app-events";
import { assertionKeys } from "./assertion-keys";
import { getApp, installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { ensureHarmonies, ensureHarmony } from "./harmony";
import { addTeamMember, createTeam } from "./teams";
import { hireInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp, type OAuthAppOptions } from "./testing/oauth-app";
import { setDeploymentStatus } from "./wake";
import { callWidgetTool } from "./widget-calls";

/**
 * 배포된 에이전트의 에이전트 계정(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 조직 소유자가 「내 연결」로 맺은 자기 토큰으로
 * 배포된 에이전트를 앱에 등록하고, 배포된 에이전트는 사람 없이 우리 키로 서명한 증서로 토큰을 받는다. 권한은 앱이 정한다.
 *
 * 법무법인의 예: 김 변호사(나, 조직 소유자)는 이벤트 기록 앱의 공간을 가졌다. 앱의 관리자는 코디네이터에게 「메디웨이 자문」만 배정한다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const ISSUER = "http://127.0.0.1:3800";
const JWKS = `${ISSUER}/oauth/jwks.json`;
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL, assertion: process.env.KERNEL_ASSERTION_KEY };
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const CARDS = [{ title: "메디웨이 자문", owners: ["lawyer-kim"] }, { title: "B사 소송", owners: ["lawyer-kim"] }];
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let server: OAuthApp | undefined;
const cast = { secret: "", deployment: "" };

const app = (): OAuthApp => server as OAuthApp;

const header = (channel?: string) => ({ kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0", ...(channel === undefined ? {} : { channel: { key: channel, day: "2026-11-06" } }) }) as const;

/** 그 채널에 선, 배포된 에이전트가 연 세션 */
const inChannel = async (key: string, instanceId: string = cast.deployment): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(key), createdAt: "2026-11-06T00:00:00.000Z", instanceId })).id;

/** 그 사람이 배포된 에이전트와 나누는 DM */
const dmOf = async (userId: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(), createdAt: "2026-11-06T00:00:00.000Z", openedBy: userId, instanceId: cast.deployment })).id;

/** 그 사람이 「내 연결」에서 앱에 자기 연결을 맺는다 */
const linkAs = async (config: KernelConfig, userId: string, subject: string): Promise<void> =>
{
    const started = await startAppConnect("case-records", { holder: `person:${userId}` }, config);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    app().signIn(subject);
    await finishAppConnect("case-records", Object.fromEntries(new URL((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "").searchParams), config);
};

/** 그 세션의 화면이 `list_cards` 를 호출해 받은 카드. 앱을 쓰지 못하면 그 이유이다 */
const cardsIn = async (sessionId: string): Promise<ReadonlyArray<string> | string> =>
{
    const called = await callWidgetTool("case-records", "list_cards", {}, { sessionId }, me);

    if (!called.ok)
    {
        return called.reason;
    }

    const content = (called.value as { readonly content?: ReadonlyArray<{ readonly text?: string }> }).content ?? [];

    return JSON.parse(content[0]?.text ?? "[]") as ReadonlyArray<string>;
};

const serve = async (overrides: Partial<OAuthAppOptions> = {}): Promise<void> =>
{
    const keys = assertionKeys(root);

    if (!keys.ok)
    {
        throw new Error("키를 읽지 못했다");
    }

    server = await startOAuthApp({ openid: true, agents: { scope: "agents.write", jwks: (uri) => (uri === JWKS ? keys.jwks : undefined) }, cards: CARDS, ...overrides });
    await installApp({ id: "case-records", name: "이벤트 기록", server: { url: server.url }, permissions: [], agents: { scope: "agents.write", manageUrl: `${server.base}/agents` } }, me);
};

/** 소유자가 연결하고 코디네이터를 등록한 뒤, 앱의 관리자가 「메디웨이 자문」을 배정한다. 그 에이전트의 클라이언트 번호다 */
const seated = async (): Promise<string> =>
{
    await serve();
    await linkAs(me, LOCAL_USER.id, "lawyer-kim");

    expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });

    const [client] = app().agentClients();

    app().assign("메디웨이 자문", client?.clientId ?? "");

    return client?.clientId ?? "";
};

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-agent-accounts-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    process.env.KERNEL_ASSERTION_KEY = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
});

beforeEach(async () =>
{
    process.env.OS_PUBLIC_URL = ISSUER;
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.secret = (await createTeam("메디웨이 자문", me, new Date(), { visibility: "private" }))?.id ?? "";
    cast.deployment = await hireInLedger(me, "코디네이터");
    await addTeamMember(cast.secret, { type: "instance", instanceId: cast.deployment }, me);
});

afterEach(async () =>
{
    await server?.close();
    server = undefined;
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_VAULT_KEY", saved.key], ["OS_PUBLIC_URL", saved.publicUrl], ["KERNEL_ASSERTION_KEY", saved.assertion]] as const)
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

describe("에이전트 계정의 등록", () =>
{
    it("조직 소유자가 「내 연결」을 맺을 때는 에이전트 등록의 범위를 함께 청하고, 구성원이 맺을 때는 청하지 않는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");
        await linkAs(colleague, COLLEAGUE_USER.id, "lawyer-lee");

        const [owner, member] = app().records.authorize.map((query) => (query.get("scope") ?? "").split(" "));

        expect(owner).toContain("agents.write");
        expect(member).not.toContain("agents.write");
    });

    it("소유자의 토큰을 처음 접근 토큰으로 실어 배포의 이름과 우리 창의 공개 키 주소만 건네고, 앱은 그 배포를 소유자의 에이전트로 세우며 비밀은 오가지 않는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });

        const [registration] = app().records.agentRegistrations;
        const [client] = app().agentClients();

        expect(registration?.authorization).toMatch(/^Bearer at_/);
        expect(registration?.body).toEqual({ client_name: "코디네이터", grant_types: ["client_credentials"], token_endpoint_auth_method: "private_key_jwt", token_endpoint_auth_signing_alg: "ES256", jwks_uri: JWKS });
        expect(client).toMatchObject({ name: "코디네이터", owner: "lawyer-kim", jwksUri: JWKS });
        expect(await me.store.getAppCredential(me.tenantId, "case-records", `agent:${cast.deployment}`)).toMatchObject({ kind: "agent", status: "connected", clientId: client?.clientId, issuer: app().issuer });
        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });
        expect(app().agentClients()).toHaveLength(1);
    });

    it("구성원은 등록하지 못하고, 소유자가 연결하지 않았거나 그 연결에 등록의 범위가 없으면 등록하지 않는다", async () =>
    {
        await serve({ grantScope: "cards.read cards.write openid" });

        expect(await registerAgent("case-records", cast.deployment, colleague)).toEqual({ ok: false, reason: "forbidden" });
        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: false, reason: "not-connected" });

        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: false, reason: "scope" });
        expect(await registerAgent("case-records", "없는-배포", me)).toEqual({ ok: false, reason: "missing-deployment" });
        expect(app().agentClients()).toEqual([]);
    });

    it("「내 연결」은 조직 소유자에게만 앱 줄 아래에 배포마다의 등록과 앱의 권한 화면을 싣는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        expect((await connectionsFor("me", me))?.rows[0]?.agents).toEqual({ manageUrl: `${app().base}/agents`, ready: true, agents: [{ deploymentId: cast.deployment, name: "코디네이터", state: "not-registered" }] });

        await registerAgent("case-records", cast.deployment, me);

        expect((await connectionsFor("me", me))?.rows[0]?.agents?.agents).toEqual([{ deploymentId: cast.deployment, name: "코디네이터", state: "registered" }]);
        expect((await connectionsFor("me", colleague))?.rows[0]?.agents).toBeUndefined();
    });
});

describe("하모니의 에이전트 계정", () =>
{
    /** 하모니의 내부 줄(agent_instance)을 세우고 소유자가 앱을 연결한다 */
    const harmonyAndApp = async (): Promise<string> =>
    {
        const harmony = (await ensureHarmony(me, new Date()))?.id ?? "";

        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        return harmony;
    };

    it("「내 연결」의 에이전트 계정에 하모니는 서지 않고, 소유자가 하모니를 등록하려 하면 managed 로 거절한다 — 하모니는 운영의 에이전트다", async () =>
    {
        const harmony = await harmonyAndApp();

        expect((await connectionsFor("me", me))?.rows[0]?.agents?.agents.map((each) => each.deploymentId)).toEqual([cast.deployment]);
        expect(await registerAgent("case-records", harmony, me)).toEqual({ ok: false, reason: "managed" });
        expect(app().agentClients()).toEqual([]);
    });

    /** 운영의 표시가 없던 때의 하모니의 등록을 흉내 낸다. 표시를 잠깐 떼고 등록한 뒤 되돌리고, 앱의 관리자가 「메디웨이 자문」을 배정한다 */
    const registeredBeforeRule = async (harmony: string): Promise<void> =>
    {
        const definition = (await me.store.getAgentInstance(me.tenantId, harmony))?.agentId ?? "";
        const managed = await me.store.getAgent(me.tenantId, definition);

        await me.store.updateAgent(me.tenantId, definition, { ...managed?.config ?? blankConfig("하모니"), metadata: {} }, new Date().toISOString());
        expect(await registerAgent("case-records", harmony, me)).toEqual({ ok: true });
        await me.store.updateAgent(me.tenantId, definition, managed?.config ?? blankConfig("하모니"), new Date().toISOString());

        const [client] = app().agentClients();

        app().assign("메디웨이 자문", client?.clientId ?? "");
    };

    it("규칙 전에 선 하모니의 등록은 서버가 뜰 때 조직마다 거둔다. 앱의 등록과 금고의 줄을 삭제하고 다시 실행해도 같으며, 거두기 전에도 하모니의 턴은 그 계정을 싣지 않는다(2026-11-19)", async () =>
    {
        const harmony = await harmonyAndApp();

        await registeredBeforeRule(harmony);

        expect((await connectionsFor("me", me))?.rows[0]?.agents?.agents.map((each) => each.deploymentId)).toEqual([cast.deployment]);
        expect(await cardsIn(await inChannel(`team:${cast.secret}`, harmony))).not.toEqual(["메디웨이 자문"]);

        await ensureHarmonies(me, new Date());

        expect(app().agentClients()).toEqual([]);
        expect((await me.store.listAppCredentials(me.tenantId)).filter((row) => row.kind === "agent")).toEqual([]);
        expect(await forgetManagedAgentAccounts(me)).toBe(0);
    });

    it("앱이 하모니의 등록 삭제를 받지 않아도 금고의 줄은 지운다. 다른 배포된 에이전트의 등록은 그대로 둔다", async () =>
    {
        const harmony = await harmonyAndApp();

        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });
        await registeredBeforeRule(harmony);
        await server?.close();
        server = undefined;

        expect(await forgetManagedAgentAccounts(me)).toBe(1);
        expect((await me.store.listAppCredentials(me.tenantId)).filter((row) => row.kind === "agent").map((row) => row.holder)).toEqual([agentHolder(cast.deployment)]);
    });
});

describe("에이전트 계정으로 호출하기", () =>
{
    it("채널의 턴은 사람의 연결 없이 그 배포의 서명으로 토큰을 받아 앱이 그 에이전트에게 배정한 카드만 받고, 증서의 발급자와 주체는 클라이언트 번호이며 받는 이는 인가 서버다", async () =>
    {
        const clientId = await seated();

        expect(await cardsIn(await inChannel(`team:${cast.secret}`))).toEqual(["메디웨이 자문"]);
        expect(app().records.assertions).toEqual([expect.objectContaining({ iss: clientId, sub: clientId, aud: app().issuer })]);

        const [form] = app().records.token.filter((each) => each.get("grant_type") === "client_credentials");

        expect(form?.get("client_assertion_type")).toBe("urn:ietf:params:oauth:client-assertion-type:jwt-bearer");
        expect(form?.has("client_secret")).toBe(false);
        expect(form?.get("resource")).toBe(app().url);
    });

    it("DM 의 턴은 그 배포와 나눠도 에이전트 계정이 아니라 그 사람의 연결을 쓴다", async () =>
    {
        await seated();

        expect(await cardsIn(await dmOf(LOCAL_USER.id))).toEqual(["메디웨이 자문", "B사 소송"]);
        expect(await cardsIn(await dmOf(COLLEAGUE_USER.id))).not.toEqual(expect.any(Array));
        expect(app().records.assertions).toEqual([]);
    });

    it("소유자가 「권한 확인」을 누르면 받아 둔 토큰을 버리고 다시 서명해 앱이 지금 준 범위를 받고, 구성원은 누르지 못한다", async () =>
    {
        await seated();
        await cardsIn(await inChannel(`team:${cast.secret}`));

        expect(await checkAgentAccount("case-records", cast.deployment, me)).toEqual({ ok: true, scope: "cards.read cards.write" });
        expect(app().records.assertions).toHaveLength(2);
        expect(await checkAgentAccount("case-records", cast.deployment, colleague)).toEqual({ ok: false, reason: "forbidden" });
        expect(await checkAgentAccount("case-records", "없는-배포", me)).toEqual({ ok: false, reason: "absent" });
    });

    it("받아 둔 토큰은 끝나기 전까지 다시 쓰고, 앱이 그 토큰을 401 로 거절하면 갱신 토큰 없이 다시 서명해 받는다", async () =>
    {
        await seated();

        const thread = await inChannel(`team:${cast.secret}`);

        await cardsIn(thread);
        await cardsIn(thread);

        expect(app().records.assertions).toHaveLength(1);

        app().expireAll();

        expect(await cardsIn(thread)).toEqual(["메디웨이 자문"]);
        expect(app().records.assertions).toHaveLength(2);
        expect(app().records.token.some((form) => form.get("grant_type") === "refresh_token")).toBe(false);
    });
});

describe("에이전트 계정 거두기", () =>
{
    it("소유자가 등록을 거두면 관리 토큰으로 앱의 등록을 삭제하고(RFC 7592), 다음 턴은 그 채널의 줄로 돌아간다", async () =>
    {
        await seated();

        expect(await unregisterAgent("case-records", cast.deployment, colleague)).toBe("forbidden");
        expect(await unregisterAgent("case-records", cast.deployment, me)).toBe("removed");
        expect(app().agentClients()).toEqual([]);
        expect(await me.store.getAppCredential(me.tenantId, "case-records", `agent:${cast.deployment}`)).toBeUndefined();
        expect(await cardsIn(await inChannel(`team:${cast.secret}`))).not.toEqual(expect.any(Array));
        expect(await unregisterAgent("case-records", cast.deployment, me)).toBe("absent");
    });

    it("배포를 보관하거나 앱을 삭제하면 그 배포의 에이전트 계정을 앱에서도 삭제한다", async () =>
    {
        await seated();
        await setDeploymentStatus(cast.deployment, "archive", me);

        expect(app().agentClients()).toEqual([]);
        expect(await me.store.getAppCredential(me.tenantId, "case-records", `agent:${cast.deployment}`)).toBeUndefined();

        cast.deployment = await hireInLedger(me, "두 번째 코디네이터");

        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });

        await removeApp("case-records", me);

        expect(app().agentClients()).toEqual([]);
        expect(await getApp("case-records", me)).toBeUndefined();
    });

    it("앱이 등록을 삭제했으면 그 줄은 다시 등록해야 하고 그 턴은 채널의 줄로 내려가지 않으며, 다시 등록하면 새 클라이언트로 선다", async () =>
    {
        const first = await seated();
        const [client] = app().agentClients();

        await fetch(`${app().base}/as/register/${first}`, { method: "DELETE", headers: { authorization: `Bearer ${client?.registrationAccessToken ?? ""}` } });

        expect(await cardsIn(await inChannel(`team:${cast.secret}`))).not.toEqual(expect.any(Array));
        expect(await me.store.getAppCredential(me.tenantId, "case-records", `agent:${cast.deployment}`)).toMatchObject({ status: "needs-reconnect", reason: "revoked" });

        const accounts = await agentAccounts((await getApp("case-records", me)) ?? { id: "", name: "", server: { url: "" }, permissions: [] }, me);

        expect(accounts?.agents).toEqual([{ deploymentId: cast.deployment, name: "코디네이터", state: "needs-reregister" }]);
        expect(await registerAgent("case-records", cast.deployment, me)).toEqual({ ok: true });
        expect(app().agentClients().map((each) => each.clientId)).not.toContain(first);
        expect(app().agentClients()).toHaveLength(1);
    });
});
