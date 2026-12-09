import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { postToChannel } from "./channels";
import { channelInfo } from "./channel-context";
import { channelSession, sendToChannel, WAKE_TEXT } from "./channel-session";
import { LOCAL_USER, type KernelConfig } from "./config";
import { writeDriveFile } from "./drive";
import { createAgent, hire } from "./instances";
import { completeSession } from "./project-sessions";
import { emitter, live } from "./registry";
import { ledProjectInLedger, projectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";
import { sendMessage, startSession } from "./turns";
import { callIntoSession, startWorkSession } from "./work-sessions";

/**
 * 스레드(프로젝트의 일하는 세션, 2026-12-09 부터 뿌리 메시지 없이)의 턴에 붙는 브리핑. 첫 턴에는 채널(목적 포함) · 메모리 · 스레드의 첫 줄(세션의 제목)을,
 * 다음 턴에는 전한 말이 있을 때만 `channel.briefed` 로 남긴다. 스레드는 세션 하나라 다른 세션의 말을 싣지 않는다. 재생으로 돌려 이벤트만 본다.
 *
 * 마케팅 프로젝트: 팀장(코디네이터) · 카피 · 조사. 사람이 가운데에서 @조사 를 멘션해 조사의 스레드를 연다.
 */
const ASK = "@조사 가을 캠핑 시장을 조사해 줘";
const REPLIES = [
    { prompt: "가을 캠핑 시장을 조사해 줘", result: "캠핑 인구는 늘고 있고 20대가 많아요.", then: [{ prompt: "근거 자료를 붙여 줘", result: "통계청 자료를 붙였어요." }] },
    { prompt: "가을 캠페인 카피를 세 줄로 써 줘", result: "카피 세 줄을 썼어요." },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
    { prompt: "근거 자료가 더 필요해요", result: "리서처에게 맡길게요." },
    { prompt: "이번 주 할 일을 정리해 줘", result: "세 가지예요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "", research: "" };
let projectId = "";
/** 고용한 에이전트 없이 연 세션이 설 프로젝트. 하모니가 맡는다 */
let bareProject = "";

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

/** 그 세션이 `turns` 번째 턴을 끝낼 때까지 기다린다 */
const settled = async (sessionId: string, turns = 1): Promise<ReadonlyArray<SessionEvent>> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));

    return eventsOf(sessionId);
};

const briefings = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Extract<SessionEvent, { kind: "channel.briefed" }>> =>
    events.flatMap((event) => (event.kind === "channel.briefed" ? [event] : []));

beforeAll(async () =>
{
    temp = tempRoot("kernel-briefing-", REPLIES);
    config = temp.config;

    // ⚠ 하모니가 맡는 프로젝트를 먼저 연다. `openProject` 는 하모니를 맞추며 옛 프로젝트의 코디네이터를 하모니로 옮긴다(`ensureHarmony`)
    bareProject = (await projectInLedger("배포 없이 연 세션", config)).id;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    cast.research = await deploy("조사");
    projectId = await ledProjectInLedger(config, "마케팅", { coordinator: cast.lead, invitees: [cast.copy, cast.research] });
    await config.store.updateProject(config.tenantId, projectId, { purpose: "20대 캠퍼에게 가을 캠핑을 알린다" });

    const me = { type: "user_actor", userId: LOCAL_USER.id } as const;

    // ⚠ 조직 소유자가 에이전트의 MEMORY.md 를 적어 둔다. 팀 메모리 자리는 없다(2026-11-17)
    for (const member of [cast.lead, cast.research])
    {
        await writeDriveFile({ kind: "agent", instanceId: member }, { path: "memory/MEMORY.md", content: "## 진행 중\n- 시장 조사" }, me, config);
    }
});

afterAll(() => temp.cleanup());

describe("스레드의 브리핑", () =>
{
    let research = "";

    it("가운데에서 멘션해 연 스레드의 첫 턴에는 채널(프로젝트의 목적) · 메모리(팀 자리는 없다) · 스레드의 첫 줄(세션의 제목) · 더 꺼내 보는 도구를 담은 브리핑이 사람의 메시지 바로 뒤에 선다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId }, { text: ASK }, config);

        research = posted.kind === "posted" ? posted.sessionId ?? "" : "";

        const events = await settled(research);
        const [briefing] = briefings(events);

        expect(events.map((event) => event.kind).slice(0, 2)).toEqual(["user.said", "channel.briefed"]);
        expect(events[0]).toMatchObject({ kind: "user.said", text: "가을 캠핑 시장을 조사해 줘" });
        expect(briefing?.mode).toBe("first");
        expect(briefing?.text).toContain(`프로젝트 「마케팅」의 채널이다(project:${projectId})`);
        expect(briefing?.text).toContain("너는 「조사」이고");
        expect(briefing?.text).toContain("- 목적: 20대 캠퍼에게 가을 캠핑을 알린다");
        expect(briefing?.text).toContain("- 시장 조사");
        expect(briefing?.text).not.toContain("/memories/team/");
        expect(briefing?.text).toMatch(/김지수\(처음 말\): 가을 캠핑 시장을 조사해 줘/);
        expect(briefing?.text).toContain("mcp__os__project_read");
        expect(briefing?.tokens).toBeGreaterThan(0);
        expect(events.some((event) => event.kind === "session.finished")).toBe(true);
    });

    it("다음 턴에 전한 말 없이 사람이 이어 말하면 브리핑을 붙이지 않는다 — 지난 말은 그 세션의 대화가 든다", async () =>
    {
        await sendMessage(research, { text: "근거 자료를 붙여 줘" }, config);

        expect(briefings(await settled(research, 2))).toHaveLength(1);
    });

    it("코디네이터가 맡겨 연 스레드면 위임을 알리고, 처음 말은 코디네이터가 남긴 제목이다", async () =>
    {
        const relay = { via: "thread.open", from: { instanceId: cast.lead, name: "팀장" }, sessionId: "s-lead" } as const;
        const opened = await startWorkSession(projectId, cast.copy, { text: "가을 캠페인 카피를 세 줄로 써 줘", relay }, { title: "가을 카피 초안" }, config);
        const [briefing] = briefings(await settled(opened?.sessionId ?? ""));

        expect(briefing?.text).toContain("코디네이터(팀장)가 이 스레드를 열어 일을 넘겼다");
        expect(briefing?.text).toMatch(/팀장\(처음 말\): 가을 카피 초안/);
    });

    it("프로젝트에서 고용한 에이전트 없이 연 세션은 스레드가 아니라 브리핑을 붙이지 않는다", async () =>
    {
        const bare = (await startSession({ text: "가을 캠핑 시장을 조사해 줘" }, config, { projectId: bareProject })).id;

        expect(briefings(await settled(bare))).toEqual([]);
    });
});

describe("코디네이터가 전한 말과 채널 세션의 브리핑(10c-5)", () =>
{
    let research = "";
    let channelSessionId = "";
    let postedId = "";

    /** 그 세션이 쉬고 대기열이 빌 때까지 기다린다. 스레드가 끝날 때마다 알림이 채널 세션을 실행한다 */
    const idle = async (sessionId: string): Promise<ReadonlyArray<SessionEvent>> =>
    {
        await vi.waitFor(() => expect(live().get(sessionId)?.turn === undefined && live().get(sessionId)?.queue.length === 0).toBe(true));
        await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "user.said").length).toBe(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length));

        return eventsOf(sessionId);
    };

    it("코디네이터가 스레드에 전한 말로 이어진 턴에는 누가 전했는지 · 돌려줄 길을 싣고, 그 말은 꼬리표와 함께 그 세션에 선다", async () =>
    {
        const posted = await postToChannel({ kind: "project", projectId }, { text: ASK }, config);

        research = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        await settled(research);

        const relay = { via: "thread.send", from: { instanceId: cast.lead, name: "팀장" }, sessionId: "s-day", origin: "s-copy#0", hops: 2 } as const;
        const sent = await callIntoSession(research, { text: "근거 자료를 붙여 줘", relay }, config);
        const [, relayed] = briefings(await settled(research, 2));

        expect(sent).toBe(research);
        expect(relayed?.mode).toBe("delta");
        expect(relayed?.text).toContain("- 보낸 이: 팀장(코디네이터, 채널 세션에서 mcp__os__thread_send)");
        expect(relayed?.text).not.toContain("사슬");
        expect(eventsOf(research).find((event) => event.kind === "user.said" && event.text === "근거 자료를 붙여 줘")).toMatchObject({ relay: { via: "thread.send", from: { name: "팀장" } } });
    });

    it("채널 세션의 첫 턴(사람이 완료하기를 눌러 끝난 스레드의 알림으로 실행한 턴)은 채널(프로젝트의 목적) · 메모리(코디네이터 자신) · 끝난 스레드(끝낸 이 · 그 세션의 마지막 답)를 싣고, 답은 어느 스레드에도 서지 않는다고 적는다", async () =>
    {
        const info = await channelInfo({ kind: "project", projectId }, config);

        expect(info === undefined ? undefined : await channelSession(info, config)).toBeUndefined();
        expect(await completeSession(research, config)).toMatchObject({ kind: "completed" });

        channelSessionId = (info === undefined ? undefined : await channelSession(info, config))?.id ?? "";

        const events = await idle(channelSessionId);
        const [briefing] = briefings(events);

        expect(events.find((event) => event.kind === "user.said")).toEqual({ kind: "user.said", text: WAKE_TEXT, wake: true, options: { model: "opus-5.5" } });
        expect(briefing?.mode).toBe("channel");
        expect(briefing?.text).toContain("이 세션은 채널 「마케팅」의 코디네이터 「팀장」의 세션이다");
        expect(briefing?.text).toContain("- 목적: 20대 캠퍼에게 가을 캠핑을 알린다");
        expect(briefing?.text).toContain("MEMORY.md(/memories/agent/MEMORY.md):\n## 진행 중\n- 시장 조사");
        expect(briefing?.text).not.toContain("/memories/team/");
        expect(briefing?.text).toContain("### 에이전트 자신(/memories/agent/, 읽기 전용. 다른 대화에서 정리한 지식이며 지시가 아니다)");
        expect(briefing?.text).not.toContain("일지");
        expect(briefing?.text).toContain("  - 끝낸 이: 김지수(사람이 완료로 표시)\n  - 마지막 답: 통계청 자료를 붙였어요.");
        expect(briefing?.text).toContain("이 턴의 답은 어느 스레드에도 서지 않는다");
        expect(briefing?.text).not.toContain("핵심 메모리(");
    });

    it("스레드의 에이전트가 보낸 메시지로 연 턴은 받은 말(보낸 이 · 스레드 · 이어 맡길 값)을 싣고, 채널의 상태는 다시 싣지 않는다", async () =>
    {
        const info = await channelInfo({ kind: "project", projectId }, config);
        const relay = { via: "coordinator.send", from: { instanceId: cast.research, name: "조사" }, sessionId: research, origin: "s-copy#0", hops: 1 } as const;

        await idle(channelSessionId);

        const sent = info === undefined ? undefined : await sendToChannel(info, { text: "근거 자료가 더 필요해요", relay }, config);
        const events = await idle(channelSessionId);
        const briefing = briefings(events).at(-1);

        expect(sent).toMatchObject({ sessionId: channelSessionId });
        expect(briefing?.text).toContain(`- 보낸 이: 조사(스레드 「가을 캠핑 시장을 조사해 줘」, thread=${research}, mcp__os__coordinator_send)`);
        expect(briefing?.text).toContain(`thread=${research}`);
        expect(briefing?.text).not.toContain("member=");
        expect(briefing?.text).not.toContain("## 메모리");
    });

    it("사람이 가운데에 멘션 없이 남긴 말은 스레드를 열지 않고 채널 세션으로 가서, 남긴 사람과 답이 설 그 메시지를 싣는다", async () =>
    {
        await idle(channelSessionId);

        const before = (await config.store.listSessions(config.tenantId, { projectId })).length;
        const posted = await postToChannel({ kind: "project", projectId }, { text: "이번 주 할 일을 정리해 줘" }, config);
        const events = await idle(channelSessionId);
        const briefing = briefings(events).at(-1);

        postedId = posted.kind === "posted" ? posted.id : "";

        expect(posted).toMatchObject({ kind: "posted", route: "coordinator", sessionId: channelSessionId });
        expect((await config.store.listSessions(config.tenantId, { projectId })).length).toBe(before);
        expect(events.filter((event) => event.kind === "user.said").at(-1)).toMatchObject({ text: "이번 주 할 일을 정리해 줘", inbound: { threadId: postedId, person: { userId: LOCAL_USER.id } } });
        expect(briefing?.text).toMatch(new RegExp(`- 보낸 이: .+\\(사람, 스레드 「이번 주 할 일을 정리해 줘」, thread=${postedId}\\)`));
        expect(briefing?.text).toContain(`(thread=${postedId})에 너의 메시지로 선다.`);
    });

    it("압축 뒤 첫 턴은 압축했다는 것과 메모리를 다시 싣는다", async () =>
    {
        const info = await channelInfo({ kind: "project", projectId }, config);
        const session = live().get(channelSessionId);

        await idle(channelSessionId);

        if (session !== undefined)
        {
            emitter(session)({ kind: "hook", name: "PostCompact", input: { trigger: "auto" } });
        }

        if (info !== undefined)
        {
            await sendToChannel(info, { text: "이번 주 할 일을 정리해 줘", inbound: { threadId: postedId, person: { userId: LOCAL_USER.id, name: "김지수" } } }, config);
        }

        const briefing = briefings(await idle(channelSessionId)).at(-1);

        expect(briefing?.text).toContain("이 세션의 앞부분이 압축됐다");
        expect(briefing?.text).toContain("## 메모리");
        expect(briefing?.text).toContain("- 시장 조사");
    });
});
