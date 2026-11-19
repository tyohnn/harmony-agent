import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig, teamSlug } from "@os-playground/agents";

import { LOCAL_USER, type KernelConfig } from "../config";
import { listSpaces, writeDriveFile } from "../drive";
import { createAgent, hire } from "../instances";
import { inviteToProject } from "../projects";
import { runDeployment } from "../wake";
import { addTeamMember, createTeam, setTeamLead } from "../teams";
import { projectInLedger, startedOf } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
// ⚠ 묶음 모두(`./index`)를 먼저 읽는다. 채널 묶음을 먼저 읽으면 채널 → 커널의 턴 → 도구 묶음 모두 → 말 전하기 묶음이 덜 읽힌 채널 묶음을 호출한다
import { SYSTEM_TOOLS } from "./index";
import { WIDER_CHANNEL } from "./channel";
import { WIDER_SPACE } from "./drive";
import { AGENT_MEMORY_READONLY } from "./memory-access";
import type { ToolCaller, ToolOutcome } from "./registry";

/**
 * 에이전트는 지금 대화의 청중보다 넓은 자리에 쓰지 않는다(12b 의 쓰기 쪽). 비공개 채널이나 DM 에서 실행되는 턴이 공개 채널에 스레드를 열거나
 * 말을 전하거나 요약을 고치는 것, 공용 공간 · 공개 채널의 공간에 쓰는 것을 시스템 도구가 해요체로 거절한다.
 *
 * 배포 팀장은 마케팅(공개) · 기밀(비공개) 팀의 팀장이고, 배포 조사는 두 팀의 팀원이다.
 */
let temp: TempRoot;
let me: KernelConfig;
const cast = { lead: "", research: "", marketing: "", secret: "" };
const roots = { marketing: "", secret: "" };

const call = async (name: string, input: Readonly<Record<string, unknown>>, caller: ToolCaller): Promise<ToolOutcome> =>
{
    const tool = SYSTEM_TOOLS.find((candidate) => candidate.name === name);

    if (tool === undefined)
    {
        throw new Error(`도구가 없다: ${name}`);
    }

    return tool.call(input, caller, me);
};

/** 그 배포가 연 세션 하나를 DB 에 적는다. 스레드 · 연 사람을 주면 그 자리에 선다 */
const sessionOf = async (instanceId: string, seat: { readonly threadId?: string; readonly openedBy?: string }): Promise<ToolCaller> =>
{
    const id = randomUUID();

    await me.store.createSession({
        id,
        tenantId: me.tenantId,
        header: { kind: "header", version: 1, prompt: "옮겨 줘", model: "m", recordedAt: "2026-11-05T05:00:00.000Z", sdkVersion: "0" },
        createdAt: "2026-11-05T05:00:00.000Z",
        instanceId,
        ...seat,
    });

    return { sessionId: id, instanceId };
};

const message = async (teamId: string, text: string): Promise<string> =>
    (await me.store.addChannelMessage(me.tenantId, { id: randomUUID(), channel: { kind: "team", teamId }, author: { type: "user", userId: LOCAL_USER.id }, text, at: "2026-11-05T05:00:00.000Z" }))?.id ?? "";

const wider = (message: string): ToolOutcome => ({ ok: false, message });

beforeAll(async () =>
{
    temp = tempRoot("kernel-audience-write-");
    me = temp.config;
    cast.lead = (await hire((await createAgent(blankConfig("팀장"), me)).id, { name: "팀장" }, me))?.id ?? "";
    cast.research = (await hire((await createAgent(blankConfig("조사"), me)).id, { name: "조사" }, me))?.id ?? "";
    cast.marketing = (await createTeam("마케팅", me))?.id ?? "";
    cast.secret = (await createTeam("기밀", me, new Date(), { visibility: "private" }))?.id ?? "";

    for (const team of [cast.marketing, cast.secret])
    {
        await addTeamMember(team, { type: "instance", instanceId: cast.lead }, me);
        await addTeamMember(team, { type: "instance", instanceId: cast.research }, me);
        await setTeamLead(team, cast.lead, me);
    }

    roots.marketing = await message(cast.marketing, "가을 캠페인 일정");
    roots.secret = await message(cast.secret, "인수 대상은 가나 커피");
});

afterAll(() => temp.cleanup());

describe("비공개 채널의 턴이 쓰는 자리(12b 의 쓰기 쪽)", () =>
{
    it("비공개 채널에서 실행되는 팀장의 턴은 공개 채널에 스레드를 열지(thread.open) 못하고 그 이유를 해요체로 알린다", async () =>
    {
        const secret = await sessionOf(cast.lead, { threadId: roots.secret, openedBy: LOCAL_USER.id });

        expect(await call("thread.open", { channel: `team:${cast.marketing}`, member: "조사", title: "가나 커피 조사", brief: "인수 대상을 조사해 줘" }, secret)).toEqual(wider(WIDER_CHANNEL));
        expect(await me.store.listChannelMessages(me.tenantId, { kind: "team", teamId: cast.marketing })).toHaveLength(1);
    });

    it("비공개 채널에서 실행되는 팀장의 턴은 공개 채널의 스레드에 말을 전하지(thread.send) 못한다", async () =>
    {
        const secret = await sessionOf(cast.lead, { threadId: roots.secret, openedBy: LOCAL_USER.id });

        expect(await call("thread.send", { channel: `team:${cast.marketing}`, thread: roots.marketing, member: "조사", text: "가나 커피 인수 건도 함께 봐 줘" }, secret)).toEqual(wider(WIDER_CHANNEL));
    });

    it("비공개 채널에서 실행되는 팀장의 턴은 에이전트 메모리에 쓰지 못하고(읽기 전용), 그 채널의 메모리에는 쓴다(memory.create)", async () =>
    {
        const secret = await sessionOf(cast.lead, { threadId: roots.secret, openedBy: LOCAL_USER.id });

        expect(await call("memory.create", { path: "/memories/agent/MEMORY.md", file_text: "- 가나 커피를 인수한다" }, secret)).toEqual({ ok: false, message: AGENT_MEMORY_READONLY });
        expect(await call("memory.create", { path: `/memories/team/${teamSlug("기밀", cast.secret)}/MEMORY.md`, file_text: "- 가나 커피를 인수한다" }, secret)).toMatchObject({ ok: true });
    });

    it("비공개 채널의 턴은 공개 채널의 공간에 쓰지 못하고, 제 채널의 공간에는 쓴다. 공개 채널의 공간은 쓸 수 없는 공간으로 보인다", async () =>
    {
        const secret = await sessionOf(cast.research, { threadId: roots.secret, openedBy: LOCAL_USER.id });

        expect(await call("drive.write", { space: `team:${cast.marketing}`, path: "인수.md", content: "가나 커피" }, secret)).toEqual(wider(WIDER_SPACE));
        expect(await call("drive.write", { space: `team:${cast.secret}`, path: "인수.md", content: "가나 커피" }, secret)).toMatchObject({ ok: true, data: { version: 1 } });
        expect((await listSpaces({ type: "session_actor", sessionId: secret.sessionId }, me))?.map((space) => [space.name, space.writable])).toEqual([["공용", false], ["마케팅", false], ["기밀", true]]);
    });

    it("그 세션에서 호출된 앱도 같은 문을 지나 공개 채널의 공간에 쓰지 못한다", async () =>
    {
        const secret = await sessionOf(cast.research, { threadId: roots.secret, openedBy: LOCAL_USER.id });

        expect(await writeDriveFile({ kind: "team", teamId: cast.marketing }, { path: "앱.md", content: "가나 커피" }, { type: "app_actor", appId: "sample-todo", sessionId: secret.sessionId }, me)).toEqual({ kind: "denied", wider: true });
    });
});

describe("DM 의 턴이 쓰는 자리(12b 의 쓰기 쪽)", () =>
{
    it("DM 의 턴은 DM 을 연 사람이 허락하지 않으면 그 사람이 구성원인 채널의 공간에도 쓰지 못한다. 그 채널의 다른 구성원이 함께 보는 자리다", async () =>
    {
        const dm = await sessionOf(cast.research, { openedBy: LOCAL_USER.id });

        expect(await call("drive.write", { space: `team:${cast.marketing}`, path: "메모.md", content: "가나 커피" }, dm)).toEqual(wider(WIDER_SPACE));
        expect(await call("drive.write", { space: `team:${cast.secret}`, path: "메모.md", content: "가나 커피" }, dm)).toEqual(wider(WIDER_SPACE));
    });
});

describe("공개 채널의 턴이 쓰는 자리(12b 의 쓰기 쪽)", () =>
{
    it("공개 채널의 턴은 조직의 누구나 보는 대화라 지금처럼 그 채널의 공간에 쓰고 그 채널의 핵심 메모리를 고친다", async () =>
    {
        const open = await sessionOf(cast.lead, { threadId: roots.marketing, openedBy: LOCAL_USER.id });

        expect(await call("drive.write", { space: `team:${cast.marketing}`, path: "일정.md", content: "10월" }, open)).toMatchObject({ ok: true });
        expect(await call("memory.create", { path: `/memories/team/${teamSlug("마케팅", cast.marketing)}/MEMORY.md`, file_text: "- 10월에 연다" }, open)).toMatchObject({ ok: true });
    });
});

describe("「지금 실행」으로 연 세션이 쓰는 자리(2026-11-06)", () =>
{
    it("지금 실행으로 연 세션은 조직의 청중이라 프로젝트 공간에 쓴다", async () =>
    {
        const runner = (await hire((await createAgent(blankConfig("정리"), me)).id, { name: "정리", initialMessage: "카드 목록을 정리해 줘" }, me))?.id ?? "";
        const project = await projectInLedger("장보기", me);

        await inviteToProject(project.id, { type: "instance", instanceId: runner }, me);

        const started = startedOf(await runDeployment(runner, me));

        expect(await call("drive.write", { space: `project:${project.id}`, path: "할-일-카드.md", content: "우유 사기" }, { sessionId: started?.id ?? "", instanceId: runner })).toMatchObject({ ok: true, data: { version: 1 } });
    });
});
