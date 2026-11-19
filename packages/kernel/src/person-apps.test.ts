import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { blankConfig, memoryStore, systemPrincipal } from "@os-playground/agents";
import { personHolder } from "@os-playground/apps";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { callHolder } from "./app-auth/credentials";
import { connectionsFor } from "./app-auth/connections";
import { toolFilterOf } from "./app-tool-filter";
import { installApp, listApps } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, localConfig, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { withSessionRunner } from "./runner";
import { seatLoad } from "./seat-load";
import { projectMadeBy } from "./testing/fixtures";
import { sealLogin } from "./testing/sealed-login";
import { changeToolPermissions } from "./tool-permissions";
import { channelToggles, setChannelToggle } from "./toggles";

/**
 * 앱과 연결은 사람마다이고 턴은 실행 주체의 것으로 돈다(2026-11-18, `docs/decisions/2026-11-18-앱과-연결은-사람마다이고-턴은-실행-주체의-것으로-돈다.md`).
 *
 * 나(소유자)와 동료(구성원)가 같은 조직에 있다. 나는 「노트」를, 동료는 「보드」를 추가했다. 실행 주체를 정하는 규칙 하나하나는 도메인의 `runner.test.ts` 가,
 * 턴에 싣는 연결은 `app-credential-holder.test.ts` 가 잰다. 여기서는 그 규칙이 턴의 앱 · 켜기 메뉴 · 연결 목록까지 이어지는지를 본다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const CLOSED = "http://127.0.0.1:1/mcp";

let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let system: KernelConfig;
let deployment = "";

const app = (id: string, name: string) => ({ id, name, server: { url: `${CLOSED}?${id}` }, permissions: [] });

const header = () => ({ kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-18T00:00:00.000Z", sdkVersion: "0" }) as const;

/** 그 사람이 만든 프로젝트와 그 채널에 선 배포의 세션. 세션은 프로젝트 안에서만 연다(2026-11-17) */
const projectOf = async (userId: string): Promise<{ readonly projectId: string; readonly sessionId: string }> =>
{
    const projectId = await projectMadeBy(userId, { name: `프로젝트 ${randomUUID().slice(0, 8)}`, teamIds: [], coordinator: deployment }, me);
    const session = await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: { ...header(), channel: { key: `project:${projectId}` } }, instanceId: deployment, createdAt: "2026-11-18T00:00:00.000Z" });

    return { projectId, sessionId: session.id };
};

const sessionIn = async (userId: string): Promise<string> => (await projectOf(userId)).sessionId;

/** 사람이 열지 않고 채널 · 프로젝트에도 서지 않은 배포의 세션(일정 · 웹훅으로 실행한 턴) */
const unattended = async (): Promise<string> =>
    (await me.store.createSession({ id: randomUUID(), tenantId: me.tenantId, header: header(), instanceId: deployment, createdAt: "2026-11-18T00:00:00.000Z" })).id;

/** 그 세션의 턴이 싣는 앱의 번호. `starter` 는 그 턴을 시작한 사람이다 */
const loadedIn = async (sessionId: string, starter?: string, definitionSkills: ReadonlyArray<{ readonly type: string; readonly skill_id: string }> = []) =>
{
    const runner = await withSessionRunner(sessionId, system, starter ?? null);

    return { runner, load: await seatLoad(sessionId, { id: deployment, definitionSkills }, await listApps(runner), runner) };
};

const ids = (apps: ReadonlyArray<{ readonly id: string }>): ReadonlyArray<string> => apps.map((each) => each.id);

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-person-apps-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY ??= Buffer.alloc(32, 7).toString("base64");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    system = kernelFor(me.tenantId, systemPrincipal("schedule"), me);
    await ensureTenant(me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    deployment = (await hire((await createAgent(blankConfig("비서"), me)).id, { name: "비서" }, me))?.id ?? "";
    await installApp(app("notes", "노트"), me);
    await installApp(app("board", "보드"), colleague);
});

describe("턴은 실행 주체의 앱으로 돈다", () =>
{
    it("턴은 실행 주체가 추가한 앱과 그 사람의 연결만 싣는다", async () =>
    {
        const mine = await loadedIn(await sessionIn(LOCAL_USER.id));
        const theirs = await loadedIn(await sessionIn(COLLEAGUE_USER.id), LOCAL_USER.id);

        expect(ids(mine.load.apps)).toEqual(["notes"]);
        expect(callHolder(mine.runner)).toBe(personHolder(LOCAL_USER.id));
        // 남이 만든 프로젝트의 턴은 내가 시작했어도 그 프로젝트를 만든 사람의 것이다
        expect(ids(theirs.load.apps)).toEqual(["board"]);
        expect(callHolder(theirs.runner)).toBe(personHolder(COLLEAGUE_USER.id));
    });

    it("에이전트 정의가 적은 앱이라도 실행 주체가 추가하지 않았으면 싣지 않고 「추가하지 않은 앱」으로 알린다", async () =>
    {
        const { load } = await loadedIn(await sessionIn(LOCAL_USER.id), undefined, [{ type: "custom", skill_id: "board:triage" }, { type: "custom", skill_id: "notes:daily" }, { type: "anthropic", skill_id: "pdf" }]);

        expect(ids(load.apps)).toEqual(["notes"]);
        expect(ids(load.skillApps)).toEqual(["notes"]);
        expect(load.missing).toEqual(["board"]);
    });

    it("사람도 프로젝트도 없는 턴은 앱을 싣지 않는다", async () =>
    {
        const { runner, load } = await loadedIn(await unattended());

        expect(load.apps).toEqual([]);
        expect(callHolder(runner)).toBeUndefined();
        // 사람이 시작했으면 그 사람의 앱이다
        expect(ids((await loadedIn(await unattended(), COLLEAGUE_USER.id)).load.apps)).toEqual(["board"]);
    });

    it("조직의 도구 권한은 사람이 추가한 앱에도 걸린다", async () =>
    {
        await installApp(app("board", "보드"), me);
        expect(await changeToolPermissions("board", [{ tool: "delete_card", policy: "block" }], me)).toMatchObject({ ok: true });

        const filter = await toolFilterOf({ id: "board" }, colleague);

        expect(filter?.("delete_card")).toBe(false);
        expect(filter?.("list_cards")).toBe(true);
    });
});

describe("두 사람", () =>
{
    it("두 사람: 한 사람의 추가 · 연결 · 끈 줄이 다른 사람의 목록 · 턴 어디에도 나오지 않는다", async () =>
    {
        const mine = await projectOf(LOCAL_USER.id);
        const theirs = await projectOf(COLLEAGUE_USER.id);
        const mySeat = { kind: "project", projectId: mine.projectId } as const;

        await sealLogin("notes", "my-token", `${CLOSED}?notes`, me, personHolder(LOCAL_USER.id));
        expect(await setChannelToggle(mySeat, { kind: "app", id: "notes" }, false, me)).toBe("saved");

        // 목록
        expect(ids(await listApps(colleague))).toEqual(["board"]);
        expect((await connectionsFor(colleague))?.holder).toBe(personHolder(COLLEAGUE_USER.id));
        expect((await connectionsFor(colleague))?.rows.map((row) => row.appId)).not.toContain("notes");
        expect((await channelToggles({ kind: "project", projectId: theirs.projectId }, colleague))?.apps.map((row) => row.id)).toEqual(["board"]);
        // 턴
        const theirTurn = await loadedIn(theirs.sessionId);

        expect(ids(theirTurn.load.apps)).toEqual(["board"]);
        expect(theirTurn.load.off?.apps.has("notes")).toBe(false);
        expect((await me.store.listAppCredentials(me.tenantId)).map((row) => row.holder)).toEqual([personHolder(LOCAL_USER.id)]);
        // 내 것은 그대로다
        expect(ids(await listApps(me))).toEqual(["notes"]);
        expect((await channelToggles(mySeat, me))?.apps.find((row) => row.id === "notes")?.on).toBe(false);
    });
});
