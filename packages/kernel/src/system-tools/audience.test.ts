import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Principal } from "@os-playground/agents";

import { COLLEAGUE_USER } from "../auth/seed";
import { kernelFor, LOCAL_USER, systemKernel, type KernelConfig } from "../config";
import { writeDriveFile } from "../drive";
import { createAgent, hire } from "../instances";
import { inviteToProject } from "../projects";
import { projectInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
// ⚠ 묶음 모두(`./index`)를 먼저 읽는다. 채널 묶음을 먼저 읽으면 채널 → 커널의 턴 → 도구 묶음 모두 → 말 전하기 묶음이 덜 읽힌 채널 묶음을 호출한다
import { SYSTEM_TOOLS } from "./index";
import { NO_CHANNEL } from "./channel";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 에이전트는 그 대화를 보는 사람이 볼 수 없는 것을 꺼내지 않는다(12b). 시스템 도구 `project.read` · `project.search` · `drive.*` 의 범위를 잰다.
 *
 * 나(소유자)가 마케팅(공개) · 기밀(비공개) · 금고(비공개) 프로젝트를 만들었고, 고용한 에이전트 카피를 셋 모두에 더했다. 동료는 공개인 마케팅만 본다.
 */
const COLLEAGUE: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

let temp: TempRoot;
let me: KernelConfig;
let colleague: KernelConfig;
const cast = { copy: "", marketing: "", secret: "", vault: "" };
const roots = { marketing: "", secret: "" };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller, config: KernelConfig): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool.call(input, caller, config);
};

const data = (outcome: ToolOutcome): Readonly<Record<string, unknown>> => (outcome.ok ? outcome.data : {});

const keysOf = (value: unknown, key: string): ReadonlyArray<unknown> =>
    Array.isArray(value) ? value.map((row: unknown) => (typeof row === "object" && row !== null && key in row ? (row as Record<string, unknown>)[key] : undefined)) : [];

/** 카피가 연 세션 하나를 DB 에 적는다. 스레드 · 연 사람을 주면 그 자리에 선다 */
const sessionOf = async (seat: { readonly projectId?: string; readonly openedBy?: string }): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await me.store.createSession({
        id,
        tenantId: me.tenantId,
        header: { kind: "header", version: 1, prompt: "찾아 줘", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-05T05:00:00.000Z",
        instanceId: cast.copy,
        ...seat,
    });

    return { sessionId: id, instanceId: cast.copy };
};

const message = async (projectId: string, text: string): Promise<string> =>
    (await me.store.addChannelMessage(me.tenantId, { id: randomUUID(), channel: { kind: "project", projectId }, author: { type: "user", userId: LOCAL_USER.id }, text, at: "2026-11-05T05:00:00.000Z" }))?.id ?? "";

beforeAll(async () =>
{
    temp = tempRoot("kernel-audience-tools-");
    me = temp.config;
    colleague = kernelFor(me.tenantId, COLLEAGUE, temp.config);

    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    cast.copy = (await hire((await createAgent(blankConfig("카피"), me)).id, { name: "카피" }, me))?.id ?? "";
    cast.marketing = (await projectInLedger("마케팅", me)).id;
    cast.secret = (await projectInLedger("기밀", me, { visibility: "private" })).id;
    cast.vault = (await projectInLedger("금고", me, { visibility: "private" })).id;

    for (const project of [cast.marketing, cast.secret, cast.vault])
    {
        await inviteToProject(project, { type: "instance", instanceId: cast.copy }, me);
    }

    roots.marketing = await message(cast.marketing, "가을 캠페인 일정");
    roots.secret = await message(cast.secret, "인수 대상은 가나 커피");
    await message(cast.vault, "금고 비밀번호 바꾸기");
    await writeDriveFile({ kind: "project", projectId: cast.secret }, { path: "인수.md", content: "# 가나 커피 인수" }, { type: "user_actor", userId: LOCAL_USER.id }, me);
});

afterAll(() => temp.cleanup());

describe("DM 의 에이전트(12b)", () =>
{
    it("사람이 구성원이 아닌 비공개 채널을 DM 의 에이전트가 읽으려 하면 찾지 못했다고 답한다. 에이전트가 그 채널의 구성원이어도 같다", async () =>
    {
        const dm = await sessionOf({ openedBy: COLLEAGUE_USER.id });

        expect(await call("project.read", { channel: `project:${cast.secret}` }, dm, colleague)).toEqual({ ok: false, message: NO_CHANNEL });
        expect(keysOf(data(await call("project.read", {}, dm, colleague)).channels, "channel")).toEqual([`project:${cast.marketing}`]);
        expect(data(await call("project.search", { query: "가나 커피" }, dm, colleague)).hits).toEqual([]);
        expect(keysOf(data(await call("drive.list", {}, dm, colleague)).spaces, "space")).not.toContain(`project:${cast.secret}`);
        expect((await call("drive.read", { space: `project:${cast.secret}`, path: "인수.md" }, dm, colleague)).ok).toBe(false);
    });

    it("사람이 볼 수 있는 비공개 채널이면 DM 의 에이전트가 함께 읽는다", async () =>
    {
        const dm = await sessionOf({ openedBy: LOCAL_USER.id });

        expect((await call("project.read", { channel: `project:${cast.secret}` }, dm, me)).ok).toBe(true);
        expect(data(await call("drive.read", { space: `project:${cast.secret}`, path: "인수.md" }, dm, me))).toMatchObject({ content: "# 가나 커피 인수" });
    });
});

describe("채널의 스레드(12b)", () =>
{
    it("공개 채널의 스레드에서는 비공개 채널을 읽지 못하고 공개 채널만 읽는다", async () =>
    {
        const thread = await sessionOf({ projectId: cast.marketing, openedBy: LOCAL_USER.id });

        expect(await call("project.read", { channel: `project:${cast.secret}` }, thread, me)).toEqual({ ok: false, message: NO_CHANNEL });
        expect(keysOf(data(await call("project.read", {}, thread, me)).channels, "channel")).toEqual([`project:${cast.marketing}`]);
        expect((await call("drive.read", { space: `project:${cast.secret}`, path: "인수.md" }, thread, me)).ok).toBe(false);
        expect(data(await call("project.search", { query: "가나 커피" }, thread, me)).hits).toEqual([]);
    });

    it("비공개 채널의 스레드에서는 그 채널과 공개 채널만 읽고, 다른 비공개 채널은 읽지 않는다", async () =>
    {
        const thread = await sessionOf({ projectId: cast.secret, openedBy: LOCAL_USER.id });

        expect(keysOf(data(await call("project.read", {}, thread, me)).channels, "channel")).toEqual(expect.arrayContaining([`project:${cast.secret}`, `project:${cast.marketing}`]));
        expect(keysOf(data(await call("project.read", {}, thread, me)).channels, "channel")).toHaveLength(2);
        expect(await call("project.read", { channel: `project:${cast.vault}` }, thread, me)).toEqual({ ok: false, message: NO_CHANNEL });
        expect(data(await call("drive.read", { space: `project:${cast.secret}`, path: "인수.md" }, thread, me))).toMatchObject({ version: 1 });
    });
});

describe("사람 없이 실행되는 세션(12b)", () =>
{
    it("일정 · 웹훅 · 앱 이벤트로 실행한 고용한 에이전트의 세션은 결과가 갈 자리가 없으면 공개 채널만 읽는다", async () =>
    {
        const woken = await sessionOf({});
        const system = systemKernel(me.tenantId, "schedule", me);

        expect(keysOf(data(await call("project.read", {}, woken, system)).channels, "channel")).toEqual([`project:${cast.marketing}`]);
        expect(await call("project.read", { channel: `project:${cast.secret}` }, woken, system)).toEqual({ ok: false, message: NO_CHANNEL });
        expect(keysOf(data(await call("drive.list", {}, woken, system)).spaces, "space")).toEqual(["org", `project:${cast.marketing}`]);
    });
});
