import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appConnection, disconnectApp, finishAppConnect, startAppConnect, type ConnectFinish } from "./app-auth/connect";
import { connectionsFor, sessionConnection } from "./app-auth/connections";
import { bearerFor } from "./app-auth/credentials";
import { appTurn } from "./app-turn";
import { removeApp } from "./app-events";
import { installApp } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import type { RunContext } from "./run";
import { withSessionCredentials } from "./session-spec";
import { addTeamMember, createTeam } from "./teams";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";

/**
 * 앱의 자격 증명은 대화가 열린 자리(청중)의 것이다(`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 * 법무법인의 예: 변호사마다 볼 수 있는 이벤트가 달라서, 한 사람이 맺은 연결이 다른 사람이 보는 대화에 실리면 안 된다.
 *
 * 명부: 나(소유자)와 동료(구성원). 「인수 준비」는 나와 동료가 든 비공개 팀이고, 「마케팅」은 공개 팀이다. 시험 앱 서버는 OpenID Connect 를 받는다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let server: OAuthApp | undefined;
const cast = { secret: "", open: "" };

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal });

const manifest = (app: OAuthApp) => ({ id: "secure-app", name: "이벤트 기록", server: { url: app.url }, permissions: [] });

/** 그 사람이 그 주인의 줄을 맺는다. 인가 서버에는 `subject` 로 로그인한다 */
const connectAs = async (config: KernelConfig, holder: string, subject: string): Promise<ConnectFinish | { readonly ok: false; readonly reason: string }> =>
{
    const started = await startAppConnect("secure-app", { holder }, config);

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

/** 그 채널에 선 세션(코디네이터의 채널 세션) */
const inChannel = async (key: string): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(key), createdAt: "2026-11-05T00:00:00.000Z" })).id;

/** 그 세션의 턴이 앱 서버에 실을 토큰을 동의한 사람 */
const subjectInTurn = async (sessionId: string): Promise<string | undefined> =>
{
    const turn = await appTurn([manifest(server as OAuthApp)], sessionId, context(), await withSessionCredentials(sessionId, me));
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
    cast.secret = (await createTeam("인수 준비", me, new Date(), { visibility: "private" }))?.id ?? "";
    cast.open = (await createTeam("마케팅", me))?.id ?? "";
    await addTeamMember(cast.secret, { type: "user", userId: COLLEAGUE_USER.id }, me);
    server = await startOAuthApp({ openid: true });
    await installApp(manifest(server), me);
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

describe("부름이 싣는 줄", () =>
{
    it("DM 의 턴은 그 사람이 맺은 줄을 싣고, 다른 사람의 DM 에는 싣지 않는다", async () =>
    {
        await connectAs(me, `person:${LOCAL_USER.id}`, "lawyer-kim");

        expect(await subjectInTurn(await dmOf(LOCAL_USER.id))).toBe("lawyer-kim");
        expect(await subjectInTurn(await dmOf(COLLEAGUE_USER.id))).toBeUndefined();
    });

    it("사람의 줄은 채널의 턴에 실리지 않는다. 그 사람이 든 비공개 채널에도, 공개 채널에도", async () =>
    {
        await connectAs(colleague, `person:${COLLEAGUE_USER.id}`, "lawyer-lee");

        expect(await subjectInTurn(await inChannel(`team:${cast.secret}`))).toBeUndefined();
        expect(await subjectInTurn(await inChannel(`team:${cast.open}`))).toBeUndefined();
    });

    it("비공개 채널의 턴은 그 채널의 줄을 싣고, 채널의 줄이 없으면 조직 공개 줄을 싣는다", async () =>
    {
        await connectAs(me, "org", "firm-admin");

        expect(await subjectInTurn(await inChannel(`team:${cast.secret}`))).toBe("firm-admin");

        await connectAs(colleague, `team:${cast.secret}`, "team-acquisition");

        expect(await subjectInTurn(await inChannel(`team:${cast.secret}`))).toBe("team-acquisition");
        expect(await subjectInTurn(await inChannel(`team:${cast.open}`))).toBe("firm-admin");
    });

    it("주인의 줄이 「다시 연결」이면 조직 공개 줄로 넘어가지 않고 다시 연결해야 한다고 답한다", async () =>
    {
        const mine = `person:${LOCAL_USER.id}`;

        await connectAs(me, "org", "firm-admin");
        await connectAs(me, mine, "lawyer-kim");
        (server as OAuthApp).revokeAll();
        (server as OAuthApp).expireAll();

        const dm = await withSessionCredentials(await dmOf(LOCAL_USER.id), me);

        expect(await bearerFor(manifest(server as OAuthApp), dm, { force: true })).toEqual({ kind: "reconnect", reason: "revoked" });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", mine)).toMatchObject({ status: "needs-reconnect" });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", "org")).toMatchObject({ status: "connected" });
    });
});

describe("누가 줄을 맺는가", () =>
{
    it("사람은 자기 줄을 맺고, 다른 사람의 줄과 조직 공개 줄은 맺지 못하며 소유자는 조직 공개 줄을 맺는다", async () =>
    {
        expect(await startAppConnect("secure-app", { holder: `person:${COLLEAGUE_USER.id}` }, colleague)).toMatchObject({ ok: true });
        expect(await startAppConnect("secure-app", { holder: `person:${COLLEAGUE_USER.id}` }, me)).toEqual({ ok: false, reason: "forbidden" });
        expect(await startAppConnect("secure-app", { holder: "org" }, colleague)).toEqual({ ok: false, reason: "forbidden" });
        expect(await startAppConnect("secure-app", { holder: "org" }, me)).toMatchObject({ ok: true });
    });

    it("채널의 줄은 비공개 채널의 사람 구성원만 맺고, 공개 채널의 줄과 모양이 틀린 주인은 맺지 못한다", async () =>
    {
        expect(await startAppConnect("secure-app", { holder: `team:${cast.secret}` }, colleague)).toMatchObject({ ok: true });
        expect(await startAppConnect("secure-app", { holder: `team:${cast.open}` }, me)).toEqual({ ok: false, reason: "forbidden" });
        expect(await startAppConnect("secure-app", { holder: "everyone" }, me)).toEqual({ ok: false, reason: "forbidden" });
    });

    it("두 사람이 함께 흐름을 열어도 콜백은 state 가 맞는 사람의 줄을 잇고, 남이 그 콜백을 받아도 잇지 않는다", async () =>
    {
        const mine = await startAppConnect("secure-app", { holder: `person:${COLLEAGUE_USER.id}` }, colleague);
        const owner = await startAppConnect("secure-app", { holder: "org" }, me);

        if (!mine.ok || !owner.ok)
        {
            throw new Error("흐름을 열지 못했다");
        }

        (server as OAuthApp).signIn("lawyer-lee");

        const params = Object.fromEntries(new URL((await fetch(mine.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "").searchParams);

        expect(await finishAppConnect("secure-app", params, me)).toMatchObject({ ok: false, reason: "forbidden" });
        expect(await finishAppConnect("secure-app", params, colleague)).toMatchObject({ ok: true });
        expect(await me.store.getAppCredential(me.tenantId, "secure-app", `person:${COLLEAGUE_USER.id}`)).toMatchObject({ status: "connected", subject: "lawyer-lee" });
        expect((await me.store.getAppCredential(me.tenantId, "secure-app", "org"))?.status).toBe("pending");
    });

    it("사람의 줄을 맺으면 인가 서버가 아는 사용자(sub)를 적고, 조직 공개 줄과 채널의 줄에는 적지 않는다", async () =>
    {
        await connectAs(colleague, `person:${COLLEAGUE_USER.id}`, "lawyer-lee");
        await connectAs(me, "org", "firm-admin");

        expect(await appConnection(manifest(server as OAuthApp), `person:${COLLEAGUE_USER.id}`, colleague)).toMatchObject({ state: "connected", holder: `person:${COLLEAGUE_USER.id}`, manageable: true, subject: "lawyer-lee" });
        expect(await appConnection(manifest(server as OAuthApp), "org", colleague)).toMatchObject({ state: "connected", holder: "org", manageable: false });
        expect((await me.store.getAppCredential(me.tenantId, "secure-app", "org"))?.subject).toBeUndefined();
        expect((server as OAuthApp).records.authorize.map((query) => query.get("scope")?.split(" ").includes("openid"))).toEqual([true, false]);
    });

    it("연결 끊기는 그 주인의 줄 하나만 철회하고, 남의 줄은 끊지 못하며, 앱을 삭제하면 모든 주인의 줄을 삭제한다", async () =>
    {
        await connectAs(colleague, `person:${COLLEAGUE_USER.id}`, "lawyer-lee");
        await connectAs(me, "org", "firm-admin");

        expect(await disconnectApp("secure-app", `person:${COLLEAGUE_USER.id}`, me)).toBe("forbidden");
        expect(await disconnectApp("secure-app", `person:${COLLEAGUE_USER.id}`, colleague)).toBe("disconnected");
        expect((await me.store.listAppCredentials(me.tenantId)).map((row) => row.holder)).toEqual(["org"]);

        await connectAs(colleague, `team:${cast.secret}`, "team-acquisition");
        expect(await removeApp("secure-app", me)).toBe(true);
        expect(await me.store.listAppCredentials(me.tenantId)).toEqual([]);
        expect((server as OAuthApp).records.revoke).toHaveLength(3);
    });
});

describe("연결을 모아 보는 자리", () =>
{
    it("내 연결은 호출한 사람의 줄을 앱마다 보이고, 비공개 채널은 그 채널의 줄, 공개 채널은 조직 공개 줄을 보이며 볼 수 없는 채널은 없다", async () =>
    {
        await connectAs(colleague, `person:${COLLEAGUE_USER.id}`, "lawyer-lee");

        expect(await connectionsFor("me", colleague)).toMatchObject({ holder: `person:${COLLEAGUE_USER.id}`, rows: [{ appId: "secure-app", name: "이벤트 기록", state: "connected", manageable: true }] });
        expect(await connectionsFor("me", me)).toMatchObject({ holder: `person:${LOCAL_USER.id}`, rows: [{ appId: "secure-app", state: "not-connected", manageable: true }] });
        expect(await connectionsFor(`team:${cast.secret}`, colleague)).toMatchObject({ holder: `team:${cast.secret}`, rows: [{ state: "not-connected", manageable: true }] });
        expect(await connectionsFor(`team:${cast.open}`, colleague)).toMatchObject({ holder: "org", rows: [{ manageable: false }] });

        const outsider = await createTeam("둘만의 방", me, new Date(), { visibility: "private" });

        expect(await connectionsFor(`team:${outsider?.id ?? ""}`, colleague)).toBeUndefined();
        expect(await connectionsFor("nowhere", colleague)).toBeUndefined();
    });
});

describe("대화 안의 앱 화면이 보일 연결", () =>
{
    it("DM 의 화면은 그 사람의 연결을, 없으면 조직 전체 연결의 상태를 보이고 맺는 자리는 내 연결이다", async () =>
    {
        const dm = await dmOf(LOCAL_USER.id);

        expect(await sessionConnection(manifest(server as OAuthApp), dm, me)).toMatchObject({ state: "not-connected", protected: true, manageAt: "me", mine: true });

        await connectAs(me, "org", "firm-admin");
        expect(await sessionConnection(manifest(server as OAuthApp), dm, me)).toMatchObject({ state: "connected", manageAt: "me" });
    });

    it("비공개 채널의 화면은 그 채널의 설정에서 맺고, 남의 DM 을 보는 소유자에게는 맺는 길이 그 사람의 것이며, 볼 수 없는 세션은 없다", async () =>
    {
        expect(await sessionConnection(manifest(server as OAuthApp), await inChannel(`team:${cast.secret}`), colleague)).toMatchObject({ manageAt: `team:${cast.secret}`, mine: true });
        expect(await sessionConnection(manifest(server as OAuthApp), await inChannel(`team:${cast.open}`), colleague)).toMatchObject({ manageAt: "org" });

        const theirs = await dmOf(COLLEAGUE_USER.id);

        expect(await sessionConnection(manifest(server as OAuthApp), theirs, me)).toMatchObject({ manageAt: "me", mine: false });
        expect(await sessionConnection(manifest(server as OAuthApp), await dmOf(LOCAL_USER.id), colleague)).toBeUndefined();
    });
});
