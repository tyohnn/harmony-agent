import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { blankConfig, threadTopic, type ChannelScope, type TenantEvent } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo } from "./channel-context";
import { channelSession } from "./channel-session";
import { noteClosedThread, recordThreadTurn } from "./channel-wake";
import { LOCAL_USER, type KernelConfig } from "./config";
import { recordDmThreadTurn } from "./dm-threads";
import { createAgent, hire } from "./instances";
import { emitter, flushSession, live, loadSession } from "./registry";
import { tickClock } from "./scheduler";
import { addTeamMember, createTeam, setTeamLead } from "./teams";
import { tempRoot, type TempRoot } from "./testing/root";
import { noteIdOf } from "./thread-notes";
import { openInstanceSession } from "./turns";

/**
 * 스레드 끝 알림의 소비자(2026-11-19). 스레드가 끝나면 조직의 로그에 `thread.closed` 가 붙고, 저장된 커서를 따라가는 소비자가 그 이벤트에서 코디네이터의
 * 채널 세션 · DM 에 알림을 넘긴다. 메모리 DB 로 실행하고, 스레드 세션의 턴은 녹화 없이 그 이벤트를 직접 낸다.
 */
let temp: TempRoot;
let config: KernelConfig;
const cast = { lead: "", copy: "" };
let teamId = "";

const team = (): ChannelScope => ({ kind: "team", teamId });

const NOW = new Date("2026-11-19T01:00:00.000Z");

const deploy = async (name: string): Promise<string> => (await hire((await createAgent(blankConfig(name), config)).id, { name }, config))?.id ?? "";

const eventsOf = (sessionId: string): ReadonlyArray<SessionEvent> => live().get(sessionId)?.events.map((timed) => timed.event) ?? [];

type Noted = Extract<SessionEvent, { kind: "channel.noted" }>;

const notedIn = (sessionId: string): ReadonlyArray<Noted> => eventsOf(sessionId).filter((event): event is Noted => event.kind === "channel.noted");

/** 그 팀 채널의 채널 세션에 닿은 알림 */
const channelNotes = async (): Promise<ReadonlyArray<Noted>> =>
{
    const info = await channelInfo(team(), config);
    const record = info === undefined ? undefined : await channelSession(info, config);

    return record === undefined ? [] : notedIn(record.id);
};

/** 사람이 남긴 뿌리 메시지 */
const rootMessage = async (text: string): Promise<string> =>
{
    const id = randomUUID();

    await config.store.addChannelMessage(config.tenantId, { id, channel: team(), author: { type: "user", userId: LOCAL_USER.id }, text, at: NOW.toISOString() });

    return id;
};

/** 그 배포의 스레드 세션에서 `thread.done` 으로 끝내는 턴 하나를 낸다. 끝남은 시스템 도구처럼 DB 에 적는다 */
const closingTurn = async (instanceId: string, rootId: string, reply: string): Promise<string> =>
{
    const sessionId = (await openInstanceSession(instanceId, config, { threadId: rootId }))?.id ?? "";
    const session = await loadSession(sessionId, config);
    const turn: ReadonlyArray<SessionEvent> = [
        { kind: "user.said", text: "해 줘" },
        { kind: "tool.called", toolUseId: "done-1", name: "mcp__os__thread_done", input: { result: "끝냈어요" } },
        { kind: "tool.returned", toolUseId: "done-1", output: JSON.stringify({ result: "끝냈어요" }), isError: false },
        { kind: "assistant.text", text: reply, messageId: "msg-1", index: 0 },
        { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: reply },
    ];

    await config.store.closeThread(config.tenantId, { messageId: rootId, at: NOW.toISOString(), by: { type: "instance", instanceId }, result: "끝냈어요" });

    for (const event of turn)
    {
        if (session !== undefined)
        {
            emitter(session)(event);
        }
    }

    await flushSession(sessionId);

    return sessionId;
};

const closedEvents = async (): Promise<ReadonlyArray<TenantEvent>> =>
    (await config.store.readTenantEvents(config.tenantId, 0, 10_000)).events.filter((event) => event.kind === "thread.closed");

beforeAll(async () =>
{
    temp = tempRoot("kernel-thread-notes-");
    config = temp.config;
    cast.lead = await deploy("팀장");
    cast.copy = await deploy("카피");
    teamId = (await createTeam("마케팅", config))?.id ?? "";
    await addTeamMember(teamId, { type: "instance", instanceId: cast.lead }, config);
    await addTeamMember(teamId, { type: "instance", instanceId: cast.copy }, config);
    await setTeamLead(teamId, cast.lead, config);
});

afterAll(() => temp.cleanup());

describe("스레드 끝 알림의 소비자", () =>
{
    it("스레드가 끝나면 로그에 thread.closed 가 붙고 코디네이터의 알림은 그 이벤트에서 나간다", async () =>
    {
        const rootId = await rootMessage("가을 카피를 써 줘");
        const sessionId = await closingTurn(cast.copy, rootId, "카피 세 줄을 썼어요.");
        const appended = await recordThreadTurn(sessionId, config, NOW);

        expect(appended).toMatchObject({ kind: "thread.closed", topics: expect.arrayContaining([threadTopic(rootId), `session:${sessionId}`, `channel:team:${teamId}`]) });
        expect(Object.keys(appended ?? {}).sort()).toEqual(["at", "kind", "seq", "topics"]);
        await vi.waitFor(async () => expect((await channelNotes()).some((note) => note.threadId === rootId)).toBe(true));

        const note = (await channelNotes()).find((each) => each.threadId === rootId);

        expect(note).toMatchObject({ id: noteIdOf(appended?.seq ?? 0), agent: "카피", result: "끝냈어요", reply: "카피 세 줄을 썼어요." });
    });

    it("알림을 넘기기 전에 프로세스가 멈춰도 다음 시계가 커서 뒤의 끝난 스레드를 넘긴다", async () =>
    {
        const rootId = await rootMessage("로고 시안을 그려 줘");

        // ⚠ 사람의 「완료하기」가 끝남을 적고 로그에 덧붙인 직후 멈춘 것과 같다. 빠른 길의 넘기기는 실행하지 않는다
        await config.store.closeThread(config.tenantId, { messageId: rootId, at: NOW.toISOString(), by: { type: "user", userId: LOCAL_USER.id }, result: "" });

        const appended = await config.store.appendTenantEvent(config.tenantId, { kind: "thread.closed", topics: [threadTopic(rootId), `channel:team:${teamId}`], at: NOW.toISOString() });

        expect((await channelNotes()).some((note) => note.threadId === rootId)).toBe(false);

        const ticked = await tickClock(config, NOW);

        expect(ticked.notes).toBe(1);
        expect((await channelNotes()).find((note) => note.threadId === rootId)).toMatchObject({ id: noteIdOf(appended.seq), by: LOCAL_USER.name });
    });

    it("같은 이벤트를 두 번 넘겨도 채널 세션에는 알림이 한 번만 선다 — 알림 id 가 로그 번호에서 온다", async () =>
    {
        const rootId = await rootMessage("보도 자료를 다듬어 줘");
        const sessionId = await closingTurn(cast.copy, rootId, "다듬었어요.");
        const appended = await recordThreadTurn(sessionId, config, NOW);
        const note = { id: noteIdOf(appended?.seq ?? 0), at: appended?.at ?? NOW.toISOString() };

        await vi.waitFor(async () => expect((await channelNotes()).filter((each) => each.threadId === rootId)).toHaveLength(1));

        const again = await noteClosedThread(rootId, note, config);

        await noteClosedThread(rootId, note, config);

        expect(again?.noted).toMatchObject({ kind: "noted", woke: false });
        expect((await channelNotes()).filter((each) => each.threadId === rootId)).toHaveLength(1);
        expect((await tickClock(config, NOW)).notes).toBe(0);
    });

    it("코디네이터가 끝낸 스레드는 소비자도 넘기지 않는다 — 실행하기의 고리가 서지 않게", async () =>
    {
        const rootId = await rootMessage("일정을 정리해 줘");
        const before = await channelNotes();
        const sessionId = await closingTurn(cast.lead, rootId, "정리했어요.");
        const appended = await recordThreadTurn(sessionId, config, NOW);
        const record = await noteClosedThread(rootId, { id: noteIdOf(appended?.seq ?? 0), at: NOW.toISOString() }, config);

        expect((await closedEvents()).some((event) => event.seq === appended?.seq)).toBe(true);
        expect(record?.noted).toBeUndefined();
        expect((await channelNotes()).length).toBe(before.length);
    });

    it("DM 스레드가 끝난 것도 같은 소비자가 DM 에 넘긴다", async () =>
    {
        const dmId = (await openInstanceSession(cast.copy, config, { dm: true }))?.id ?? "";
        const threadId = (await openInstanceSession(cast.copy, config, { dmThread: { parent: dmId, title: "견적서 정리" } }))?.id ?? "";
        const thread = await loadSession(threadId, config);
        const turn: ReadonlyArray<SessionEvent> = [
            { kind: "user.said", text: "견적서를 정리해 줘" },
            { kind: "tool.called", toolUseId: "done-dm", name: "mcp__os__thread_done", input: { result: "견적서 셋을 표로 묶었어요" } },
            { kind: "tool.returned", toolUseId: "done-dm", output: "{}", isError: false },
            { kind: "assistant.text", text: "표로 묶었어요.", messageId: "msg-dm", index: 0 },
            { kind: "session.finished", subtype: "success", isError: false, costUsd: 0, durationMs: 1, turns: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, result: "표로 묶었어요." },
        ];

        for (const event of turn)
        {
            if (thread !== undefined)
            {
                emitter(thread)(event);
            }
        }

        const head = (await config.store.readTenantEvents(config.tenantId, 0, 0)).head;

        expect(await recordDmThreadTurn(threadId, turn, turn, config, NOW)).toBe(true);

        const closed = (await closedEvents()).find((event) => event.seq > head);

        expect(closed?.topics).toEqual([`session:${threadId}`, `session:${dmId}`]);
        await vi.waitFor(() => expect(notedIn(dmId)).toHaveLength(1));
        expect(notedIn(dmId)[0]).toMatchObject({ id: noteIdOf(closed?.seq ?? 0), threadId, title: "견적서 정리", agent: "카피", result: "견적서 셋을 표로 묶었어요" });
    });
});
