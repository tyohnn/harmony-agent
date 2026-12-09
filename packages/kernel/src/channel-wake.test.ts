import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, type ChannelScope, type Principal } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { COLLEAGUE_USER } from "./auth/seed";
import { channelInfo, readChannelFile } from "./channel-context";
import { channelSession, WAKE_TEXT } from "./channel-session";
import { recordThreadTurn } from "./channel-wake";
import { channelFeed, postToChannel } from "./channels";
import { kernelFor, LOCAL_USER, type KernelConfig } from "./config";
import { createAgent, hire } from "./instances";
import { completeSession } from "./project-sessions";
import { live } from "./registry";
import { sendMessage } from "./turns";
import { ledProjectInLedger } from "./testing/fixtures";
import { tempRoot, type TempRoot } from "./testing/root";

/**
 * 스레드가 끝났을 때(10c-5). 스레드(프로젝트의 일하는 세션, 2026-12-09 부터 뿌리 메시지 없이)의 에이전트가 `thread.done` 을 호출하거나 사람이 「완료하기」를 누르면 스레드가 끝나고, 커널이 코디네이터의 채널 세션에
 * 결과와 마지막 답을 곧바로 알린다. 날짜별 일지는 걷었다(2026-11-06). 중간 턴은 아무것도 하지 않는다. 재생으로 실행한다.
 *
 * 마케팅 프로젝트: 팀장(코디네이터) · 카피. 프로젝트는 늘 코디네이터를 두므로(팀은 2026-11-20 에 걷었다) 코디네이터 없는 채널은 없다.
 */
const REPLIES = [
    { prompt: "가을 카피를 세 줄로 써 줘", result: "카피 세 줄을 drafts/카피.md 에 썼어요.", done: "카피 세 줄을 drafts/카피.md 에 정리했어요", then: [{ prompt: "근거도 찾아 줘", result: "어떤 연령대의 근거가 필요한가요?" }] },
    { prompt: WAKE_TEXT, result: "끝난 스레드를 봤어요." },
];

let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
const projects = { marketing: "" };

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const channelOf = (projectId: string): ChannelScope => ({ kind: "project", projectId });

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

const settled = async (sessionId: string, turns = 1): Promise<void> =>
{
    await vi.waitFor(() => expect(eventsOf(sessionId).filter((event) => event.kind === "session.finished" || event.kind === "session.failed").length).toBeGreaterThanOrEqual(turns));
};

/** 그 프로젝트 공간의 파일 경로 */
const filesOf = async (projectId: string): Promise<ReadonlyArray<string>> =>
    (await config.store.listDriveFiles(config.tenantId, (await config.store.getSpace(config.tenantId, channelOf(projectId)))?.id ?? "")).map((file) => file.path);

/** 그 프로젝트 채널의 채널 세션에 닿은 알림 */
const notesOf = async (projectId: string): Promise<ReadonlyArray<Extract<SessionEvent, { kind: "channel.noted" }>>> =>
{
    const info = await channelInfo(channelOf(projectId), config);
    const record = info === undefined ? undefined : await channelSession(info, config);

    return eventsOf(record?.id ?? "").filter((event): event is Extract<SessionEvent, { kind: "channel.noted" }> => event.kind === "channel.noted");
};

/** 코디네이터와 구성원을 둔 프로젝트 */
const staffed = async (name: string, members: ReadonlyArray<string>, lead: string): Promise<string> =>
    ledProjectInLedger(config, name, { coordinator: lead, invitees: members.filter((member) => member !== lead) });

beforeAll(async () =>
{
    temp = tempRoot("kernel-channel-wake-", REPLIES);
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    projects.marketing = await staffed("마케팅", [cast.lead, cast.copy], cast.lead);
});

afterAll(() => temp.cleanup());

describe("스레드가 끝날 때", () =>
{
    let copySession = "";

    it("thread.done 을 호출하면 그 세션이 끝남이 되고 팀장의 채널 세션이 결과와 함께 깨어난다. 알림에는 세션 · 팀원 · 결과 줄 · 마지막 답이 실린다", async () =>
    {
        const posted = await postToChannel(channelOf(projects.marketing), { text: "@카피 가을 카피를 세 줄로 써 줘" }, config);

        copySession = posted.kind === "posted" ? posted.sessionId ?? "" : "";
        await settled(copySession);
        await vi.waitFor(async () => expect(await notesOf(projects.marketing)).toHaveLength(1));

        const [note] = await notesOf(projects.marketing);
        const info = await channelInfo(channelOf(projects.marketing), config);
        const record = info === undefined ? undefined : await channelSession(info, config);
        const feed = await channelFeed(channelOf(projects.marketing), config);

        expect((await config.store.getSession(config.tenantId, copySession))?.closure).toMatchObject({ by: { type: "instance", instanceId: cast.copy }, result: "카피 세 줄을 drafts/카피.md 에 정리했어요" });
        expect(feed?.sessions.find((line) => line.sessionId === copySession)?.closed).toMatchObject({ type: "instance", by: "카피", result: "카피 세 줄을 drafts/카피.md 에 정리했어요" });
        expect(note).toMatchObject({ sessionId: copySession, title: "가을 카피를 세 줄로 써 줘", agent: "카피", result: "카피 세 줄을 drafts/카피.md 에 정리했어요", reply: "카피 세 줄을 drafts/카피.md 에 썼어요." });
        expect(note).not.toHaveProperty("threadId");
        expect(note?.line).toMatch(new RegExp(`^- \\d\\d:\\d\\d \\[가을 카피를 세 줄로 써 줘\\]\\(/projects/${projects.marketing}\\?session=${copySession}\\) · 카피$`));
        await settled(record?.id ?? "");
        expect(eventsOf(record?.id ?? "").find((event) => event.kind === "user.said")).toEqual({ kind: "user.said", text: WAKE_TEXT, wake: true, options: { model: "opus-5.5" } });
    });

    it("끝나도 채널 공간에 일지 · 스레드 파일을 쓰지 않는다(2026-11-06). 알림의 한 줄에 때 · 그 세션으로 가는 링크를 단 제목 · 끝낸 이가 선다", async () =>
    {
        const [note] = await notesOf(projects.marketing);

        expect(await filesOf(projects.marketing)).toEqual([]);
        expect(note?.line).toMatch(new RegExp(`^- \\d\\d:\\d\\d \\[가을 카피를 세 줄로 써 줘\\]\\(/projects/${projects.marketing}\\?session=${copySession}\\) · 카피$`));
        expect(copySession).not.toBe("");
    });

    it("끝난 스레드에 사람이 말을 남기면 다시 열리고, 그 중간 턴(사람에게 되묻기)이 끝나도 팀장에게 알리지 않는다", async () =>
    {
        expect(await sendMessage(copySession, { text: "근거도 찾아 줘" }, config)).toBe("sent");
        await settled(copySession, 2);

        expect((await config.store.getSession(config.tenantId, copySession))?.closure).toBeUndefined();
        expect((await channelFeed(channelOf(projects.marketing), config))?.sessions.find((line) => line.sessionId === copySession)?.closed).toBeUndefined();
        expect(await recordThreadTurn(copySession, config)).toBeUndefined();
        expect(await notesOf(projects.marketing)).toHaveLength(1);
    });

    it("사람이 완료하기를 누르면 같은 알림이 간다. 끝낸 이는 그 사람이고 결과는 비며, 마지막 답은 그 세션의 마지막 답이다", async () =>
    {
        const completed = await completeSession(copySession, config);

        await vi.waitFor(async () => expect(await notesOf(projects.marketing)).toHaveLength(2));

        const note = (await notesOf(projects.marketing)).at(-1);

        expect(completed).toMatchObject({ kind: "completed", closure: { by: { type: "user", userId: LOCAL_USER.id }, result: "" } });
        expect(note).toMatchObject({ sessionId: copySession, agent: "카피", by: "김지수", reply: "어떤 연령대의 근거가 필요한가요?" });
        expect(note).not.toHaveProperty("result");
        expect(note?.line).toContain(`?session=${copySession}) · 김지수`);
        expect(await completeSession("00000000-0000-4000-8000-000000000000", config)).toEqual({ kind: "missing" });
    });

    it("프로젝트를 만든 사람이 아니면 완료하기를 누를 수 없다(2026-11-18). 공개 프로젝트를 보기만 하는 사람의 완료는 코디네이터를 실행하지 않는다", async () =>
    {
        const colleague: Principal = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name };

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        expect(await completeSession(copySession, kernelFor(config.tenantId, colleague, config))).toEqual({ kind: "view-only" });
        expect(await notesOf(projects.marketing)).toHaveLength(2);
    });

    it("알림 한 줄의 시각은 채널의 시간대로 센다. 서울의 밤 11시 55분에 끝난 스레드는 23:55 로 선다", async () =>
    {
        const late = new Date("2026-11-05T14:55:00.000Z");
        const before = (await notesOf(projects.marketing)).length;

        expect(await completeSession(copySession, config, late)).toMatchObject({ kind: "completed" });
        await vi.waitFor(async () => expect(await notesOf(projects.marketing)).toHaveLength(before + 1));
        expect((await notesOf(projects.marketing)).at(-1)?.line).toContain("- 23:55 [가을 카피를 세 줄로 써 줘]");
    });
});
