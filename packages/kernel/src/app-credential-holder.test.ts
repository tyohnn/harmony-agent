import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { blankConfig, memoryStore, systemPrincipal } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appConnection, disconnectApp, finishAppConnect, startAppConnect, type ConnectFinish } from "./app-auth/connect";
import { connectionsFor, sessionConnection } from "./app-auth/connections";
import { bearerFor } from "./app-auth/credentials";
import { appTurn } from "./app-turn";
import { installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import type { RunContext } from "./run";
import { withSessionCredentials } from "./session-spec";
import { createTeam } from "./teams";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";
import { sealLogin } from "./testing/sealed-login";

/**
 * 연결(로그인)은 사람마다만이다(`docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`). 금고의 줄은 (조직, 사람, 앱 번호)마다
 * 하나이고, 턴은 그 턴의 실행 주체의 줄 하나를 싣는다.
 *
 * 명부: 나(소유자)와 동료(구성원). 「마케팅」은 공개 팀이다. 시험 앱 서버는 OpenID Connect 를 받는다. 두 사람 모두 같은 앱을 추가했다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const MINE = `person:${LOCAL_USER.id}`;
const THEIRS = `person:${COLLEAGUE_USER.id}`;
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let server: OAuthApp | undefined;
let marketing = "";

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal });

const manifest = (app: OAuthApp) => ({ id: "secure-app", name: "이벤트 기록", server: { url: app.url }, permissions: [] });

/** 그 사람이 제 줄을 맺는다. 인가 서버에는 `subject` 로 로그인한다 */
const connectAs = async (config: KernelConfig, subject: string): Promise<ConnectFinish | { readonly ok: false; readonly reason: string }> =>
{
    const started = await startAppConnect("secure-app", {}, config);

    if (!started.ok)
    {
        return started;
    }

    (server as OAuthApp).signIn(subject);

    const location = (await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "";

    return finishAppConnect("secure-app", Object.fromEntries(new URL(location).searchParams), config);
};

const header = (channel?: string) => ({ kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0", ...(channel === undefined ? {} : { channel: { key: channel, day: "2026-11-05" } }) }) as const;

/** 그 사람이 연 DM(최근 세션) */
const dmOf = async (userId: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(), createdAt: "2026-11-05T00:00:00.000Z", openedBy: userId })).id;

/** 그 채널에 선 세션(코디네이터의 채널 세션). 사람이 열지 않는다 */
const inChannel = async (key: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(key), createdAt: "2026-11-05T00:00:00.000Z" })).id;

/** 그 사람이 만든 프로젝트. 코디네이터 에이전트를 하나 고용해 맡긴다 */
const projectBy = async (maker: string): Promise<string> =>
{
    const agent = await createAgent(blankConfig("코디네이터"), me, new Date());
    const deployment = await hire(agent.id, { name: "코디네이터" }, me, new Date());
    const project = await me.store.createProject(me.tenantId, { id: randomUUID(), name: "인수", createdAt: "2026-11-05T00:00:00.000Z", createdBy: maker, pinned: false, coordinator: { type: "instance", instanceId: deployment?.id ?? "" } });

    return project?.id ?? "";
};

/** 그 세션의 턴이 앱 서버에 실을 토큰을 동의한 사람. `by` 는 그 턴을 시작한 쪽이다 */
const subjectInTurn = async (sessionId: string, by: KernelConfig = me): Promise<string | undefined> =>
{
    const turn = await appTurn([manifest(server as OAuthApp)], sessionId, context(), await withSessionCredentials(sessionId, by));
    const authorization = turn.servers["secure-app"]?.headers?.Authorization;

    return authorization === undefined ? undefined : (server as OAuthApp).subjectOf(authorization.replace(/^Bearer /, ""));
};

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-credential-holder-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
});

beforeEach(async () =>
{
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    marketing = (await createTeam("마케팅", me))?.id ?? "";
    server = await startOAuthApp({ openid: true });
    await installApp(manifest(server), me);
    await installApp(manifest(server), colleague);
});

afterEach(async () =>
{
    await server?.close();
    server = undefined;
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

describe("턴은 실행 주체의 연결만 싣는다", () =>
{
    it("두 사람: DM 의 턴은 그 DM 을 연 사람의 줄을 싣고, 다른 사람의 DM 에는 싣지 않는다", async () =>
    {
        await connectAs(me, "lawyer-kim");

        expect(await subjectInTurn(await dmOf(LOCAL_USER.id))).toBe("lawyer-kim");
        expect(await subjectInTurn(await dmOf(COLLEAGUE_USER.id))).toBeUndefined();
        // ⚠ 남의 DM 을 보는 소유자가 호출해도 그 DM 을 연 사람의 줄이다
        expect(await subjectInTurn(await dmOf(COLLEAGUE_USER.id), me)).toBeUndefined();
    });

    it("채널의 턴은 그 턴을 시작한 사람의 줄을 싣는다. 사람 없이 실행된 채널의 턴은 어느 줄도 싣지 않는다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");

        const channel = await inChannel(`team:${marketing}`);

        expect(await subjectInTurn(channel, colleague)).toBe("lawyer-lee");
        expect(await subjectInTurn(channel, me)).toBeUndefined();
        expect(await subjectInTurn(channel, kernelFor(me.tenantId, systemPrincipal("channel"), me))).toBeUndefined();
    });

    it("프로젝트와 그 고용한 에이전트의 턴은 프로젝트를 만든 사람의 줄을 싣는다. 구성원이 시작해도, 사람 없이 실행돼도 그렇다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");
        await connectAs(me, "lawyer-kim");

        const project = await projectBy(COLLEAGUE_USER.id);
        const channel = await inChannel(`project:${project}`);

        expect(await subjectInTurn(channel, me)).toBe("lawyer-lee");
        expect(await subjectInTurn(channel, kernelFor(me.tenantId, systemPrincipal("schedule"), me))).toBe("lawyer-lee");
    });

    it("실행 주체의 줄이 「다시 연결」이면 다른 줄로 넘어가지 않고 다시 연결해야 한다고 답한다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");
        await connectAs(me, "lawyer-kim");
        (server as OAuthApp).revokeAll();
        (server as OAuthApp).expireAll();

        const dm = await withSessionCredentials(await dmOf(LOCAL_USER.id), me);

        expect(await bearerFor(manifest(server as OAuthApp), dm, { force: true })).toEqual({ kind: "reconnect", reason: "revoked" });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", MINE)).toMatchObject({ status: "needs-reconnect" });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", THEIRS)).toMatchObject({ status: "connected" });
    });
});

describe("누가 줄을 맺는가", () =>
{
    it("연결은 (조직, 사람, 앱 번호)마다 하나이고, 다른 사람의 연결은 어떤 길로도 싣지 않는다 — 사람은 제 줄만 맺고 사람 없이 실행되는 길은 맺지 못한다", async () =>
    {
        expect(await startAppConnect("secure-app", {}, colleague)).toMatchObject({ ok: true });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", THEIRS)).toMatchObject({ status: "pending" });
        expect(await startAppConnect("secure-app", {}, kernelFor(me.tenantId, systemPrincipal("schedule"), me))).toEqual({ ok: false, reason: "forbidden" });
        expect((await me.store.listAppCredentials(me.tenantId)).map((row) => row.holder)).toEqual([THEIRS]);
    });

    it("두 사람: 함께 흐름을 열어도 콜백은 state 가 맞는 사람의 줄을 잇고, 남이 그 콜백을 받아도 잇지 않는다", async () =>
    {
        const mine = await startAppConnect("secure-app", {}, colleague);
        const owner = await startAppConnect("secure-app", {}, me);

        if (!mine.ok || !owner.ok)
        {
            throw new Error("흐름을 열지 못했다");
        }

        (server as OAuthApp).signIn("lawyer-lee");

        const params = Object.fromEntries(new URL((await fetch(mine.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "").searchParams);

        expect(await finishAppConnect("secure-app", params, me)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await finishAppConnect("secure-app", params, colleague)).toMatchObject({ ok: true });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", THEIRS)).toMatchObject({ status: "connected", subject: "lawyer-lee" });
        expect((await me.store.getAppCredential(me.tenantId, "secure-app", MINE))?.status).toBe("pending");
    });

    it("연결하면 인가 서버가 아는 사용자(sub)를 적고, 남의 줄은 상태만 보이며 다룰 수 없다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");

        expect(await appConnection(manifest(server as OAuthApp), THEIRS, colleague)).toMatchObject({ state: "connected", holder: THEIRS, manageable: true, subject: "lawyer-lee" });
        expect(await appConnection(manifest(server as OAuthApp), THEIRS, me)).toMatchObject({ holder: THEIRS, manageable: false });
        expect((server as OAuthApp).records.authorize.map((query) => query.get("scope")?.split(" ").includes("openid"))).toEqual([true]);
    });

    it("두 사람: 연결 끊기는 호출한 사람의 줄 하나만 철회하고, 남의 줄은 그대로다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");
        await connectAs(me, "lawyer-kim");

        expect(await disconnectApp("secure-app", me)).toBe("disconnected");
        expect(await disconnectApp("secure-app", me)).toBe("absent");
        expect((await me.store.listAppCredentials(me.tenantId)).map((row) => row.holder)).toEqual([THEIRS]);
        expect((server as OAuthApp).records.revoke).toHaveLength(1);
    });
});

describe("연결을 모아 보는 자리", () =>
{
    it("두 사람: 내 연결은 호출한 사람의 줄만 앱마다 보이고, 사람 없이 호출하면 없다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");

        expect(await connectionsFor(colleague)).toMatchObject({ holder: THEIRS, rows: [{ appId: "secure-app", name: "이벤트 기록", state: "connected", manageable: true }] });
        expect(await connectionsFor(me)).toMatchObject({ holder: MINE, rows: [{ appId: "secure-app", state: "not-connected", manageable: true }] });
        expect(await connectionsFor(kernelFor(me.tenantId, systemPrincipal("schedule"), me))).toBeUndefined();
    });
});

describe("대화 안의 앱 화면이 보일 연결", () =>
{
    it("DM 의 화면은 그 DM 을 연 사람의 연결을 보이고 맺는 자리는 내 연결이다", async () =>
    {
        const dm = await dmOf(LOCAL_USER.id);

        expect(await sessionConnection(manifest(server as OAuthApp), dm, me)).toMatchObject({ state: "not-connected", protected: true, manageAt: "me", mine: true });

        await connectAs(me, "lawyer-kim");
        expect(await sessionConnection(manifest(server as OAuthApp), dm, me)).toMatchObject({ state: "connected", manageAt: "me" });
        expect(await sessionConnection(manifest(server as OAuthApp), await dmOf(LOCAL_USER.id), colleague)).toBeUndefined();
    });

    it("두 사람: 보기만 하는 사람에게는 실행 주체의 연결 상태를 돌려주지 않는다 — 남의 DM 을 보는 소유자와 남이 만든 프로젝트를 보는 조직원은 view-only 다(보안 리뷰 2026-11-18)", async () =>
    {
        await connectAs(colleague, "lawyer-lee");

        const theirDm = await dmOf(COLLEAGUE_USER.id);
        const theirProject = await inChannel(`project:${await projectBy(COLLEAGUE_USER.id)}`);

        expect(await sessionConnection(manifest(server as OAuthApp), theirDm, me)).toBe("view-only");
        expect(await sessionConnection(manifest(server as OAuthApp), theirProject, me)).toBe("view-only");

        // 실행 주체는 제 연결의 상태를 본다
        expect(await sessionConnection(manifest(server as OAuthApp), theirDm, colleague)).toMatchObject({ state: "connected", mine: true });
        expect(await sessionConnection(manifest(server as OAuthApp), theirProject, colleague)).toMatchObject({ state: "connected", mine: true });
    });

    it("채널의 화면은 호출한 사람의 연결을 보인다. 조직 전체 · 채널의 연결은 없다", async () =>
    {
        await connectAs(colleague, "lawyer-lee");

        const channel = await inChannel(`team:${marketing}`);

        expect(await sessionConnection(manifest(server as OAuthApp), channel, colleague)).toMatchObject({ state: "connected", manageAt: "me", mine: true });
        expect(await sessionConnection(manifest(server as OAuthApp), channel, me)).toMatchObject({ state: "not-connected", manageAt: "me", mine: true });
    });
});
