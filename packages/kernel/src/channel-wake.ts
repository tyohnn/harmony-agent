import { channelTopic, clipTokens, digestLine, NOTE_REPLY_LIMIT, noteEnding, sessionTopic, threadHref, threadTitle, threadTopic, type ChannelMessage, type TenantEvent, type ThreadClosure, type WrittenFile } from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";
import { Option, Schema } from "effect";

import { channelInfo, channelRhythm, ownThread, threadLines, threadOfSession, timelineOf, type ChannelInfo, type Timeline } from "./channel-context";
import { channelStanding } from "./channel-access";
import { noteToChannel, type NoteDelivery } from "./channel-session";
import { personOf, type KernelConfig } from "./config";
import { closeRootSessions, reopenRootSessions } from "./root-sessions";
import { flushSession } from "./registry";
import { noteToLead, taskNoteTarget } from "./task-reports";
import { completeThreadTask } from "./tasks";
import { appendThreadClosed } from "./thread-notes";

/**
 * 스레드가 끝났을 때(10c-5). 스레드의 에이전트가 `thread.done` 을 호출하거나 사람이 스레드 칸에서 「완료」를 누르면 스레드가 끝난다. 그때 커널이
 * 코디네이터의 채널 세션에 곧바로 알린다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * ⚠ **날짜별 일지(`.channel/요약/<날짜>.md`)는 걷었다**(2026-11-06). 채널의 기억은 그 채널 공간의 메모리(`memory/`)이고, 스레드가 끝났다는 것은
 *    알림으로만 코디네이터에게 가며, 남길 것은 코디네이터가 그 채널의 MEMORY.md 에 적는다. 알림의 한 줄(때 · 링크를 단 제목 · 끝낸 이 · 쓴 파일)은
 *    일지의 줄과 같은 모양이라 그 함수(`digestLine`)를 그대로 쓰고, 시각은 채널의 시간대(`.channel/설정.json`)로 센다.
 * ⚠ **중간 턴은 아무것도 하지 않는다.** 사람에게 되묻거나 아직 하는 중인 턴이 끝나도 코디네이터에게 알리지 않는다.
 * ⚠ **에이전트가 끝낸 스레드는 그 턴이 끝날 때 조직의 로그에 `thread.closed` 를 덧붙인다**(2026-11-19). 마지막 답이 `thread.done` 뒤에 오기 때문이다.
 *    사람이 「완료」를 누르면 그 자리에서 덧붙인다. 알림은 그 이벤트를 읽는 소비자(`thread-notes.ts`)가 넘기고(`noteClosedThread`), 스레드 · 맡은 에이전트 · 결과 줄 ·
 *    마지막 답(길면 줄인 것) · 실패의 이유를 DB 에서 다시 읽어 싣는다. 알림의 번호는 로그 번호에서 지어 같은 이벤트를 두 번 넘겨도 한 번만 선다.
 * ⚠ 알림은 채널 세션이 쉬고 있으면 곧바로 실행하고, 실행되고 있으면 그 턴이 끝난 뒤 쌓인 알림을 한 차례로 넘긴다(`channel-session.ts`). 코디네이터가 끝낸
 *    스레드(코디네이터의 옛 스레드 세션)는 알리지 않는다. 그래서 실행하기의 고리가 서지 않는다.
 */
/** 끝난 스레드를 알림으로 넘긴 기록 */
export interface ThreadRecord
{
    readonly info: ChannelInfo;
    readonly root: ChannelMessage;
    readonly closure: ThreadClosure;
    readonly title: string;
    /** 알림의 한 줄(때 · 링크를 단 제목 · 끝낸 이 · 쓴 파일). 시각은 채널의 시간대다 */
    readonly line: string;
    /** 코디네이터의 채널 세션에 넘긴 알림. 코디네이터가 없거나 코디네이터가 끝냈으면 없다 */
    readonly noted?: NoteDelivery;
}

type Timed = Timeline["events"][number];

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const parsed = (text: string): unknown =>
{
    return Option.getOrUndefined(decodeJson(text));
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 그 이벤트들에서 os 서버의 `drive_write` 가 새 버전을 쓴 파일 */
export const writtenFiles = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<WrittenFile> =>
    events.flatMap((event): ReadonlyArray<WrittenFile> =>
    {
        if (event.kind !== "tool.called" || event.name !== "mcp__os__drive_write")
        {
            return [];
        }

        const returned = events.find((each) => each.kind === "tool.returned" && each.toolUseId === event.toolUseId);
        const output = returned?.kind === "tool.returned" && !returned.isError ? parsed(returned.output) : undefined;

        return isRecord(output) && typeof output.space === "string" && typeof output.path === "string" && typeof output.version === "number"
            ? [{ space: output.space, path: output.path, version: output.version }]
            : [];
    });

/** 세션의 마지막 턴(마지막 사람의 메시지부터 끝까지) */
const lastTurn = (events: ReadonlyArray<Timed>): ReadonlyArray<Timed> =>
{
    const starts = events.flatMap(({ event }, at) => (event.kind === "user.said" ? [at] : []));

    return events.slice(starts.at(-1) ?? 0);
};

/** 스레드를 끝내는 도구. 작업 스레드에서는 작업을 끝내는 도구도 그 스레드를 끝낸다(2026-11-23) */
const CLOSING_TOOLS = ["mcp__os__thread_done", "mcp__os__task_complete", "mcp__os__task_fail"];

/** 그 턴에서 `thread.done`(작업 스레드면 `task.complete` · `task.fail` 도)이 성공했는가 */
const doneIn = (events: ReadonlyArray<SessionEvent>): boolean =>
    events.some((event) => event.kind === "tool.called" && CLOSING_TOOLS.includes(event.name) && events.some((each) => each.kind === "tool.returned" && each.toolUseId === event.toolUseId && !each.isError));

/** 같은 파일의 여러 버전은 마지막 버전 하나로 적는다 */
const latestFiles = (files: ReadonlyArray<WrittenFile>): ReadonlyArray<WrittenFile> =>
    [...new Map(files.map((file) => [`${file.space}/${file.path}`, file] as const)).values()];

/** 끝난 스레드를 코디네이터의 채널 세션에 알린다 */
const finishThread = async (
    thread: { readonly info: ChannelInfo; readonly root: ChannelMessage },
    closure: ThreadClosure,
    end: { readonly agent: string; readonly by?: string; readonly reply?: string; readonly error?: string; readonly files: ReadonlyArray<WrittenFile>; readonly own?: boolean },
    config: KernelConfig,
    note: { readonly id: string; readonly at: string },
): Promise<ThreadRecord> =>
{
    const { info, root } = thread;
    const rhythm = await channelRhythm(info.scope, config);
    const title = threadTitle(root.text, info.roster.map((member) => member.name));
    const parts = { at: new Date(note.at), channel: info.key, title, agent: end.by ?? end.agent, href: threadHref(info.scope, root.id), files: latestFiles(end.files), failed: end.error !== undefined };
    // ⚠ 알림의 줄에는 결과를 싣지 않는다. 결과는 알림의 칸(`result`)이 따로 들고 브리핑이 한 줄로 적는다
    const line = digestLine(parts, rhythm.timezone);
    // ⚠ 코디네이터의 자기 스레드(2026-11-11)가 끝나면 알린다. 채널 세션과 따로 실행된 일이라 채널 세션이 결과를 알아야 한다
    const byCoordinator = closure.by.type === "instance" && closure.by.instanceId === info.coordinator?.instanceId && end.own !== true;
    // ⚠ 작업 스레드의 알림은 보고다(2026-11-23). 부모를 담당한 에이전트면 그 작업 스레드에, 사람이면 아무도 실행하지 않고, 그 밖은 지금처럼 코디네이터에게 간다
    const target = await taskNoteTarget(info, root.id, config);

    if (target?.kind === "person")
    {
        return { info, root, closure, title, line };
    }

    if (target?.kind === "lead")
    {
        const report = [`「${title}」 작업 스레드가 끝났어요(${end.by ?? end.agent}).`, ...(closure.result === "" ? [] : [`결과: ${closure.result}`]), ...(end.reply === undefined ? [] : [`마지막 답: ${end.reply}`])].join("\n");
        const sessionId = await noteToLead(info, target, { text: report, threadId: root.id, noteId: note.id, ...(closure.by.type === "instance" ? { agentId: closure.by.instanceId } : {}) }, config);

        return { info, root, closure, title, line, ...(sessionId === undefined ? {} : { noted: { kind: "noted", sessionId, woke: true } }) };
    }

    const noted = info.coordinator === undefined || byCoordinator
        ? undefined
        : await noteToChannel(info, {
            at: closure.at,
            threadId: root.id,
            title,
            agent: end.agent,
            line,
            ...(closure.result === "" ? {} : { result: closure.result }),
            ...(end.by === undefined ? {} : { by: end.by }),
            ...(end.reply === undefined ? {} : { reply: end.reply }),
            ...(end.error === undefined ? {} : { error: end.error }),
        }, config, note.id);

    return { info, root, closure, title, line, ...(noted === undefined ? {} : { noted }) };
};

/** 세션의 턴들 가운데 `thread.done` 이 성공한 마지막 턴. 없으면 마지막 턴이다 */
const closingTurn = (events: ReadonlyArray<Timed>): ReadonlyArray<Timed> =>
{
    const starts = events.flatMap(({ event }, at) => (event.kind === "user.said" ? [at] : []));
    const turns = starts.length === 0 ? [events] : starts.map((start, index) => events.slice(start, starts[index + 1] ?? events.length));

    return [...turns].reverse().find((turn) => doneIn(turn.map(({ event }) => event))) ?? lastTurn(events);
};

/**
 * 스레드 세션의 턴이 끝났을 때 호출한다(`turns.ts` · `durable.ts`). 그 턴에서 에이전트가 `thread.done` 으로 스레드를 끝냈으면 조직의 로그에 `thread.closed` 를
 * 덧붙이고(토픽: 뿌리 메시지 · 그 세션 · 채널) 곧바로 넘긴다. 덧붙인 이벤트를 돌려준다. 중간 턴(끝내지 않은 턴) · 채널 스레드의 세션이 아닌 세션 · DB 에 그 고용한 에이전트가
 * 끝낸 기록이 없는 턴은 `undefined` 다.
 */
export const recordThreadTurn = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<TenantEvent | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread === undefined || thread.record.instanceId === undefined)
    {
        return undefined;
    }

    const { record, root } = thread;
    const timeline = await timelineOf(record, config);
    const last = lastTurn(timeline.events).map(({ event }) => event);
    const [closure] = doneIn(last) ? await config.store.listThreadClosures(config.tenantId, [root.id]) : [];

    if (closure === undefined || closure.by.type !== "instance" || closure.by.instanceId !== record.instanceId)
    {
        return undefined;
    }

    // ⚠ 소비자가 DB 에서 그 턴의 마지막 답을 다시 읽으므로, 이 세션의 이벤트가 DB 에 다 덧붙은 뒤에 덧붙인다
    await flushSession(sessionId);

    return appendThreadClosed([threadTopic(root.id), sessionTopic(sessionId), channelTopic(root.channel)], now, config);
};

/**
 * 끝난 채널 스레드의 알림을 코디네이터의 채널 세션에 넘긴다(소비자 `thread-notes.ts` 가 `thread.closed` 하나마다 호출한다). 끝남의 기록 · 스레드 세션의 이벤트를
 * DB 에서 다시 읽어 짓는다. 그사이 다시 열린 스레드 · 없는 채널이면 `undefined` 다. 코디네이터가 없거나 코디네이터가 끝낸 스레드는 넘기지 않고 기록만 돌려준다.
 */
export const noteClosedThread = async (rootId: string, note: { readonly id: string; readonly at: string }, config: KernelConfig): Promise<ThreadRecord | undefined> =>
{
    const root = await config.store.getChannelMessage(config.tenantId, rootId);
    const info = root === undefined ? undefined : await channelInfo(root.channel, config);
    const [closure] = root === undefined || info === undefined ? [] : await config.store.listThreadClosures(config.tenantId, [rootId]);

    if (root === undefined || info === undefined || closure === undefined)
    {
        return undefined;
    }

    const sessions = await config.store.listSessions(config.tenantId, { threadIds: [rootId] });

    if (closure.by.type === "instance")
    {
        const instanceId = closure.by.instanceId;
        const record = sessions.find((each) => each.instanceId === instanceId);
        const timeline = record === undefined ? undefined : await timelineOf(record, config);
        const ending = timeline === undefined ? undefined : noteEnding(closingTurn(timeline.events).map(({ event }) => event));

        return finishThread({ info, root }, closure, {
            agent: info.names.get(instanceId) ?? "에이전트",
            ...(ending === undefined ? {} : ending),
            files: timeline === undefined ? [] : writtenFiles(timeline.events.map(({ event }) => event)),
            ...(record === undefined ? {} : { own: ownThread(root, record) }),
        }, config, note);
    }

    const userId = closure.by.userId;
    const by = info.names.get(userId) ?? (await config.store.listMembers(config.tenantId)).find((member) => member.userId === userId)?.name ?? "사람";
    const timelines = await Promise.all(sessions.map((record) => timelineOf(record, config)));
    const answered = (await threadLines(root, info, config)).filter((line) => line.role === "agent").at(-1);
    const full = answered?.text.trim() ?? "";
    const kept = clipTokens(full, NOTE_REPLY_LIMIT);
    const reply = kept.length < full.length ? `${kept}…(뒷부분 줄임)` : kept;

    return finishThread({ info, root }, closure, {
        agent: answered?.who ?? by,
        by,
        ...(reply === "" ? {} : { reply }),
        files: timelines.flatMap((timeline) => writtenFiles(timeline.events.map(({ event }) => event))),
    }, config, note);
};

export type Completed =
    /** 끝냈다. 알림은 덧붙인 `thread.closed`(번호 `seq`)를 소비자가 넘긴다 */
    | { readonly kind: "completed"; readonly closure: ThreadClosure; readonly seq: number }
    /** 없는 스레드이거나 볼 수 없는 채널이다 */
    | { readonly kind: "missing" }
    /** 그 채널의 구성원이 아니다. 완료는 코디네이터를 실행하므로 에이전트를 멘션하는 것과 같이 구성원만 누른다(12b) */
    | { readonly kind: "not-member" }
    /** 다른 사람이 만든 프로젝트의 스레드다. 보기만 한다(2026-11-18) */
    | { readonly kind: "view-only" }
    /** 사람이 호출하지 않았다 */
    | { readonly kind: "invalid" };

/**
 * 사람이 스레드 칸에서 「완료」를 눌러 스레드를 끝낸다. DB 에 끝남을 적고 조직의 로그에 `thread.closed` 를 덧붙여 그 자리에서 넘긴다. 알림의 마지막 답은
 * 그 스레드에 마지막으로 선 에이전트의 답이다. 이미 끝난 스레드면 이번 기록으로 바꾸고 다시 알린다.
 */
export const completeThread = async (messageId: string, config: KernelConfig, now: Date = new Date()): Promise<Completed> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return { kind: "invalid" };
    }

    const root = await config.store.getChannelMessage(config.tenantId, messageId);
    const standing = root === undefined ? undefined : await channelStanding(root.channel, config);

    if (standing?.member === false)
    {
        return { kind: root?.channel.kind === "project" ? "view-only" : "not-member" };
    }

    const info = root === undefined || standing === undefined ? undefined : await channelInfo(root.channel, config);
    const closure = root === undefined || info === undefined ? undefined : await config.store.closeThread(config.tenantId, { messageId, at: now.toISOString(), by: { type: "user", userId: person.userId }, result: "" });

    if (root === undefined || info === undefined || closure === undefined)
    {
        return { kind: "missing" };
    }

    await closeRootSessions(messageId, closure, config);

    // ⚠ 작업 스레드면 그 작업의 완료로 센다(2026-11-23). 사람은 무엇이든 하지만, 끝나지 않은 자식이 있거나 진행 중이 아닌 작업은 그대로 둔다
    await completeThreadTask(root, { kind: "person", userId: person.userId }, "사람이 완료로 표시했어요", config, {}, now);

    const appended = await appendThreadClosed([threadTopic(messageId), channelTopic(root.channel)], now, config);

    return { kind: "completed", closure, seq: appended.seq };
};

/** 끝난 스레드에 사람이 새 말을 남기면 다시 연다. 다시 열었으면 `true` 다 */
export const reopenThread = async (messageId: string, config: KernelConfig): Promise<boolean> =>
{
    const reopened = personOf(config) === undefined ? false : await config.store.reopenThread(config.tenantId, messageId);

    if (reopened)
    {
        await reopenRootSessions(messageId, config);
    }

    return reopened;
};
