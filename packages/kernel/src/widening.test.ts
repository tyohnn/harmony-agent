import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, type Audience, type Instance } from "@os-playground/agents";
import type { TimedEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { LOCAL_USER, type KernelConfig } from "./config";
import { readDriveFile } from "./drive";
import { createAgent, hire } from "./instances";
import { approverOf } from "./registry";
// ⚠ 묶음 모두(`./system-tools/index`)를 먼저 읽는다. 채널 묶음을 먼저 읽으면 덜 읽힌 묶음을 부른다
import { SYSTEM_TOOLS } from "./system-tools/index";
import { WIDER_CHANNEL } from "./system-tools/channel";
import { WIDER_SPACE } from "./system-tools/drive";
import { sdkToolName, type ToolCaller, type ToolOutcome } from "./system-tools/registry";
import { OS_TOKEN_ENV, openSystemTurn, systemTurnOf, takeApproval } from "./system-tools/remote";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { wideningGate, type WideningGate } from "./widening";

/**
 * DM 에서 더 넓은 자리에 쓰기는 사람에게 묻는다(12b 의 쓰기 쪽, 사람의 결정 2026-11-06). 실물 차례의 PreToolUse 훅 · `canUseTool` · SDK 어댑터가
 * 허락의 장부를 부르는 차례를 그대로 밟는다: `check`(묻는가) → `allow`(사람이 허락해 `os` 창구의 장부에 적는다) → `take`(창구가 장부에서 허락을 꺼낸다).
 *
 * 나는 조직의 소유자이고 마케팅(공개) · 기밀(비공개) 팀을 만들어 두 팀의 구성원이다. 동료는 어느 팀에도 들지 않았다. 배포 팀장은 두 팀의 팀장이고,
 * 배포 조사는 두 팀의 팀원이다.
 */
let temp: TempRoot;
let me: KernelConfig;
const cast = { lead: "", research: "", marketing: "", secret: "" };
let researcher: Instance;
let secretRoot = "";

const toolOf = (name: string): (typeof SYSTEM_TOOLS)[number] =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool;
};

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> => toolOf(name).call(input, caller, me);

const sessionOf = async (instanceId: string, seat: { readonly threadId?: string; readonly openedBy?: string }): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await me.store.createSession({
        id,
        tenantId: me.tenantId,
        header: { kind: "header", version: 1, prompt: "써 줘", model: "m", recordedAt: "2026-11-06T00:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-06T00:00:00.000Z",
        instanceId,
        ...seat,
    });

    return { sessionId: id, instanceId };
};

const dmOf = (userId: string): Audience => ({ kind: "person", userId });

/** 그 차례의 `os` 창구를 장부에 열고 허락 장부를 세운다. `take` 는 창구가 장부에서 다시 읽은 차례로 허락을 꺼낸다 */
const gateOf = async (caller: ToolCaller, audience: Audience): Promise<WideningGate & { readonly take: (toolName: string, input: unknown) => Promise<boolean> }> =>
{
    const opened = await openSystemTurn({ caller, tools: SYSTEM_TOOLS, config: me });
    const live = opened === undefined ? undefined : await systemTurnOf(caller.sessionId, `Bearer ${opened.env[OS_TOKEN_ENV] ?? ""}`, SYSTEM_TOOLS, me);

    if (opened === undefined || live === undefined)
    {
        throw new Error("os 창구의 차례를 열지 못했다");
    }

    return {
        ...wideningGate(caller, audience, me, opened.approve),
        take: async (toolName, input) =>
        {
            const tool = SYSTEM_TOOLS.find((candidate) => sdkToolName(candidate.name) === toolName);

            return tool !== undefined && takeApproval(live, tool, input);
        },
    };
};

const memo = { space: "", path: "메모.md", content: "가을 캠페인은 10월에 연다" };

beforeAll(async () =>
{
    temp = tempRoot("kernel-widening-");
    me = temp.config;
    cast.lead = (await hire((await createAgent(blankConfig("팀장"), me)).id, { name: "팀장" }, me))?.id ?? "";
    researcher = (await hire((await createAgent(blankConfig("조사"), me)).id, { name: "조사" }, me)) ?? researcher;
    cast.research = researcher.id;
    cast.marketing = (await createTeam("마케팅", me))?.id ?? "";
    cast.secret = (await createTeam("기밀", me, new Date(), { visibility: "private" }))?.id ?? "";
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

    for (const team of [cast.marketing, cast.secret])
    {
        await addTeamMember(team, { type: "instance", instanceId: cast.lead }, me);
        await addTeamMember(team, { type: "instance", instanceId: cast.research }, me);
        await setTeamLead(team, cast.lead, me);
    }

    memo.space = `team:${cast.marketing}`;
    secretRoot = (await me.store.addChannelMessage(me.tenantId, { id: randomUUID(), channel: { kind: "team", teamId: cast.secret }, author: { type: "user", userId: LOCAL_USER.id }, text: "인수 대상은 가나 커피", at: "2026-11-06T00:00:00.000Z" }))?.id ?? "";
});

afterAll(() => temp.cleanup());

describe("DM 에서 더 넓은 자리에 쓰기는 사람에게 묻는다(2026-11-06)", () =>
{
    it("DM 의 에이전트가 팀 공간에 쓰려 하면 DM 을 연 사람에게 묻고, 허락하면 쓴다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, dmOf(LOCAL_USER.id));
        const name = sdkToolName("drive.write");

        expect(await gate.check("tu-1", name, memo)).toEqual({ widening: { place: "space", name: "마케팅", file: "메모.md" }, refusal: WIDER_SPACE });
        expect(gate.asked("tu-1")?.widening.name).toBe("마케팅");

        await gate.allow("tu-1");

        expect(await call("drive.write", memo, await gate.take(name, memo) ? { ...dm, approved: true } : dm)).toMatchObject({ ok: true, data: { version: 1 } });
        expect((await readDriveFile({ kind: "team", teamId: cast.marketing }, "메모.md", { type: "user_actor", userId: LOCAL_USER.id }, me))?.content).toBe(memo.content);
    });

    it("거절하면 쓰지 않고 해요체로 답한다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, dmOf(LOCAL_USER.id));
        const name = sdkToolName("drive.write");
        const refused = { ...memo, path: "거절.md" };

        expect((await gate.check("tu-2", name, refused))?.refusal).toBe(WIDER_SPACE);
        expect(await gate.take(name, refused)).toBe(false);
        expect(await call("drive.write", refused, dm)).toEqual({ ok: false, message: WIDER_SPACE });
        expect(await readDriveFile({ kind: "team", teamId: cast.marketing }, "거절.md", { type: "user_actor", userId: LOCAL_USER.id }, me)).toBeUndefined();
    });

    it("허락은 그 호출 하나에만 쓰인다. 내용이 다른 쓰기와 두 번째 쓰기에는 쓰이지 않는다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, dmOf(LOCAL_USER.id));
        const name = sdkToolName("drive.write");

        await gate.check("tu-3", name, memo);
        await gate.allow("tu-3");

        expect(await gate.take(name, { ...memo, content: "다른 내용" })).toBe(false);
        // ⚠ SDK 의 zod 를 지난 입력은 칸의 차례가 다를 수 있다. 같은 입력이면 같은 호출로 본다
        expect(await gate.take(name, { content: memo.content, path: memo.path, space: memo.space })).toBe(true);
        expect(await gate.take(name, memo)).toBe(false);
    });

    it("DM 을 연 사람이 쓸 수 없는 공간은 묻지 않고 거절한다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: COLLEAGUE_USER.id });
        const gate = await gateOf(dm, dmOf(COLLEAGUE_USER.id));

        expect(await gate.check("tu-4", sdkToolName("drive.write"), memo)).toBeUndefined();
        expect(await call("drive.write", memo, dm)).toEqual({ ok: false, message: WIDER_SPACE });
    });

    it("비공개 채널의 차례는 공개 공간에 쓰지 못하고 묻지도 않는다", async () =>
    {
        const secret = await sessionOf(cast.research, { threadId: secretRoot, openedBy: LOCAL_USER.id });
        const gate = await gateOf(secret, { kind: "channel", channel: { kind: "team", teamId: cast.secret } });

        expect(await gate.check("tu-5", sdkToolName("drive.write"), memo)).toBeUndefined();
        expect(await call("drive.write", memo, { ...secret, approved: true })).toEqual({ ok: false, message: WIDER_SPACE });
    });

    it("DM 의 목록에는 물으면 쓸 수 있는 공간을 쓸 수 있다고 싣고 묻는다고 표시한다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const listed = await call("drive.list", {}, dm);

        expect(listed.ok ? listed.data.spaces : undefined).toEqual([
            { space: "org", name: "공용", writable: false },
            { space: `team:${cast.marketing}`, name: "마케팅", writable: true, asks: true },
            { space: `team:${cast.secret}`, name: "기밀", writable: true, asks: true },
        ]);
    });

    it("DM 의 팀장이 자기 채널에 스레드를 열려 하면 묻고, 허락하면 연다", async () =>
    {
        const dm = await sessionOf(cast.lead, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, dmOf(LOCAL_USER.id));
        const name = sdkToolName("thread.open");
        const input = { channel: `team:${cast.marketing}`, member: "조사", title: "가을 캠페인 조사", brief: "경쟁사 캠페인을 조사해 줘" };
        const before = (await me.store.listChannelMessages(me.tenantId, { kind: "team", teamId: cast.marketing })).length;

        expect(await gate.check("tu-6", name, input)).toEqual({ widening: { place: "channel", name: "마케팅", message: "@조사 가을 캠페인 조사\n경쟁사 캠페인을 조사해 줘" }, refusal: WIDER_CHANNEL });
        expect(await call("thread.open", input, dm)).toEqual({ ok: false, message: WIDER_CHANNEL });

        await gate.allow("tu-6");

        expect(await call("thread.open", input, await gate.take(name, input) ? { ...dm, approved: true } : dm)).toMatchObject({ ok: true, data: { member: "조사" } });
        expect(await me.store.listChannelMessages(me.tenantId, { kind: "team", teamId: cast.marketing })).toHaveLength(before + 1);
    });

    it("읽기 도구와 지금 대화의 범위에 쓰는 것은 묻지 않는다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, dmOf(LOCAL_USER.id));

        expect(await gate.check("tu-7", sdkToolName("drive.read"), { space: memo.space, path: "메모.md" })).toBeUndefined();
        expect(await gate.check("tu-8", "Write", { file_path: "/tmp/README.md", content: "x" })).toBeUndefined();
    });

    it("DM 의 에이전트가 에이전트 메모리에 쓰려 하면 묻지 않고 거절한다(보안 리뷰 2026-11-06). 허락해도 쓰지 않는다. 그 DM 의 메모리에는 묻지 않는다", async () =>
    {
        const audience = dmOf(LOCAL_USER.id);
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });
        const gate = await gateOf(dm, audience);
        const note = { path: "/memories/agent/캠페인.md", file_text: "---\nname: 캠페인\ndescription: 10월 캠페인\n---\n10월에 연다" };

        expect(await gate.check("tu-9", sdkToolName("memory.create"), note)).toBeUndefined();
        expect(await gate.check("tu-10", sdkToolName("memory.create"), { ...note, path: "/memories/dm/캠페인.md" })).toBeUndefined();
        expect(await call("memory.create", note, { ...dm, approved: true })).toMatchObject({ ok: false });
        expect(await readDriveFile({ kind: "agent", instanceId: cast.research }, "memory/캠페인.md", { type: "user_actor", userId: LOCAL_USER.id }, me)).toBeUndefined();
    });
});

describe("넓히는 물음에 답하는 사람(2026-11-06)", () =>
{
    const at = (event: TimedEvent["event"], seq: number): TimedEvent => ({ at: seq, event });
    const opening = at({ kind: "user.said", text: "써 줘" }, 0);
    const asked = (widening: boolean): TimedEvent =>
        at({ kind: "permission.asked", requestId: "p1", toolUseId: "t1", toolName: "mcp__os__drive_write", input: {}, ...(widening ? { widening: { place: "space", name: "마케팅", file: "메모.md" } } : {}) }, 1);

    it("DM 에서 더 넓은 자리에 쓰는 물음은 사람 없이 시작한 차례여도 DM 을 연 사람만 답한다", () =>
    {
        expect(approverOf([opening, asked(true)], "p1", "u-dm")).toBe("u-dm");
        expect(approverOf([opening, asked(false)], "p1", "u-dm")).toBeUndefined();
    });
});
