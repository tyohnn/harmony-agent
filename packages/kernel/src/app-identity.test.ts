import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { finishAppConnect, startAppConnect } from "./app-auth/connect";
import { connectionsFor } from "./app-auth/connections";
import { assertionKeys } from "./assertion-keys";
import { installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { addTeamMember, createTeam } from "./teams";
import { hireInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";
import { callWidgetTool } from "./widget-calls";

/**
 * 채널의 신원(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md` 「채널의 연결」 1단계). 에이전트는
 * 로그인하지 않는다. 비공개 채널의 차례가 채널의 신원을 받는 앱을 부르면 커널이 증서를 서명해 내밀고, 앱은 증서의 구성원 모두가 볼 수 있는 것만 준다.
 *
 * 법무법인의 예: 김 변호사(나)는 A사 인수와 B사 소송을, 이 변호사(동료)는 A사 인수만 맡는다. 둘이 든 비공개 팀 「인수 준비」의 에이전트는 A사 인수만 본다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const ISSUER = "http://127.0.0.1:3800";
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL, assertion: process.env.KERNEL_ASSERTION_KEY };
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const CARDS = [{ title: "A사 인수", owners: ["lawyer-kim", "lawyer-lee"] }, { title: "B사 소송", owners: ["lawyer-kim"] }];
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let server: OAuthApp | undefined;
const cast = { secret: "", open: "", deployment: "" };

const header = (channel?: string) => ({ kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0", ...(channel === undefined ? {} : { channel: { key: channel, day: "2026-11-05" } }) }) as const;

/** 그 채널에 선, 배포가 연 세션 */
const inChannel = async (key: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(key), createdAt: "2026-11-05T00:00:00.000Z", instanceId: cast.deployment })).id;

const dmOf = async (userId: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(), createdAt: "2026-11-05T00:00:00.000Z", openedBy: userId })).id;

/** 그 사람이 「내 연결」에서 앱에 자기 연결을 맺는다 */
const linkAs = async (config: KernelConfig, userId: string, subject: string): Promise<void> =>
{
    const started = await startAppConnect("secure-app", { holder: `person:${userId}` }, config);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    (server as OAuthApp).signIn(subject);
    await finishAppConnect("secure-app", Object.fromEntries(new URL((await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "").searchParams), config);
};

/** 그 세션의 화면이 `list_cards` 를 불러 받은 카드. 앱을 쓰지 못하면 그 까닭이다 */
const cardsIn = async (sessionId: string): Promise<ReadonlyArray<string> | string> =>
{
    const called = await callWidgetTool("secure-app", "list_cards", {}, { sessionId }, me);

    if (!called.ok)
    {
        return called.reason;
    }

    const content = (called.value as { readonly content?: ReadonlyArray<{ readonly text?: string }> }).content ?? [];

    return JSON.parse(content[0]?.text ?? "[]") as ReadonlyArray<string>;
};

const serve = async (trusted = true): Promise<void> =>
{
    const keys = assertionKeys(root);
    const other = assertionKeys(root, { KERNEL_ASSERTION_KEY: generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString() });

    if (!keys.ok || !other.ok)
    {
        throw new Error("열쇠를 읽지 못했다");
    }

    server = await startOAuthApp({ openid: true, identity: { issuer: ISSUER, jwks: () => (trusted ? keys.jwks : other.jwks) }, cards: CARDS });
    await installApp({ id: "secure-app", name: "사건 기록", server: { url: server.url }, permissions: [], identity: { grant: "jwt-bearer" } }, me);
};

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-identity-"));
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
    cast.secret = (await createTeam("인수 준비", me, new Date(), { visibility: "private" }))?.id ?? "";
    cast.open = (await createTeam("전체 공지", me))?.id ?? "";
    cast.deployment = await hireInLedger(me, "코디네이터");
    await addTeamMember(cast.secret, { type: "user", userId: COLLEAGUE_USER.id }, me);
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

describe("채널의 신원", () =>
{
    it("비공개 채널의 차례는 사람이 채널의 연결을 맺지 않아도 증서로 토큰을 받고, 구성원 모두가 볼 수 있는 카드만 받으며, DM 은 그 사람이 볼 수 있는 카드를 받는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");
        await linkAs(colleague, COLLEAGUE_USER.id, "lawyer-lee");

        expect(await cardsIn(await inChannel(`team:${cast.secret}`))).toEqual(["A사 인수"]);
        expect(await cardsIn(await dmOf(LOCAL_USER.id))).toEqual(["A사 인수", "B사 소송"]);
        expect(await cardsIn(await dmOf(COLLEAGUE_USER.id))).toEqual(["A사 인수"]);
        expect((server as OAuthApp).records.assertions).toEqual([expect.objectContaining({
            iss: ISSUER,
            sub: `${ISSUER}/channels/team/${cast.secret}`,
            act: { sub: `${ISSUER}/deployments/${cast.deployment}` },
            aud: `${(server as OAuthApp).issuer}/token`,
            "os:channel": `team:${cast.secret}`,
            "os:audience": ["lawyer-kim", "lawyer-lee"],
            "os:unlinked": 0,
        })]);
        expect(JSON.stringify((server as OAuthApp).records.assertions)).not.toMatch(/나|동료|playground\.local/);
    });

    it("구성원 가운데 앱에 연결하지 않은 사람이 있으면 아무 카드도 받지 않고, 그 사람이 연결하면 다음 부름부터 다시 내밀어 받는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        const thread = await inChannel(`team:${cast.secret}`);

        expect(await cardsIn(thread)).toEqual([]);
        expect((server as OAuthApp).records.assertions.at(-1)).toMatchObject({ "os:audience": ["lawyer-kim"], "os:unlinked": 1 });

        await linkAs(colleague, COLLEAGUE_USER.id, "lawyer-lee");

        expect(await cardsIn(thread)).toEqual(["A사 인수"]);
        expect((server as OAuthApp).records.assertions).toHaveLength(2);
    });

    it("받아 둔 토큰은 구성원이 그대로이고 끝나기 전이면 다시 쓰고, 증서를 다시 내밀지 않는다", async () =>
    {
        await serve();
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");
        await linkAs(colleague, COLLEAGUE_USER.id, "lawyer-lee");

        const thread = await inChannel(`team:${cast.secret}`);

        await cardsIn(thread);
        await cardsIn(thread);
        await cardsIn(await inChannel(`team:${cast.secret}`));

        expect((server as OAuthApp).records.assertions).toHaveLength(1);
        expect(await connectionsFor(`team:${cast.secret}`, colleague)).toMatchObject({ rows: [{ appId: "secure-app", automatic: true, manageable: false, state: "connected" }] });
        expect(await connectionsFor("me", colleague)).toMatchObject({ rows: [{ appId: "secure-app", automatic: false, manageable: true }] });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", `team:${cast.secret}`)).toMatchObject({ status: "connected", clientId: ISSUER });
    });

    it("앱이 믿지 않는 열쇠로 서명한 증서는 거절되어 그 차례는 앱을 쓰지 못하고, 공개 채널은 증서를 내밀지 않는다", async () =>
    {
        await serve(false);
        await linkAs(me, LOCAL_USER.id, "lawyer-kim");

        const presented = (): number => (server as OAuthApp).records.token.filter((form) => form.get("grant_type")?.endsWith("jwt-bearer") === true).length;

        expect(await cardsIn(await inChannel(`team:${cast.secret}`))).not.toEqual(expect.any(Array));
        expect(presented()).toBeGreaterThan(0);
        expect((server as OAuthApp).records.assertions).toEqual([]);
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", `team:${cast.secret}`)).toMatchObject({ reason: "revoked" });

        const before = presented();

        expect(await cardsIn(await inChannel(`team:${cast.open}`))).toBe("auth-required");
        expect(presented()).toBe(before);
    });
});
