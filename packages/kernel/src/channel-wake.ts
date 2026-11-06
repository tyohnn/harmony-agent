import { appendDigestLine, clipTokens, digestLine, digestPath, localDay, NOTE_REPLY_LIMIT, noteEnding, threadHref, threadTitle, type ChannelMessage, type FileAuthor, type ThreadClosure, type WrittenFile } from "@os-playground/collab";
import type { SessionEvent } from "@os-playground/session";

import { channelInfo, channelRhythm, readChannelFile, threadLines, threadOfSession, timelineOf, writeChannelFile, type ChannelInfo, type Timeline } from "./channel-context";
import { channelStanding } from "./channel-access";
import { noteToChannel, type NoteDelivery } from "./channel-session";
import { personOf, type KernelConfig } from "./config";

/**
 * 스레드가 끝났을 때(10c-5). 스레드의 에이전트가 `thread.done` 을 부르거나 사람이 스레드 칸에서 「완료」를 누르면 스레드가 끝난다. 그때 커널이 그날
 * 일지에 한 줄을 쓰고, 코디네이터의 채널 세션에 곧바로 알린다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md`
 * 「다시 정한 것 2」).
 *
 * ⚠ **중간 차례는 아무것도 하지 않는다.** 사람에게 되묻거나 아직 하는 중인 차례가 끝나도 코디네이터에게 알리지 않고 일지에도 쓰지 않는다.
 * ⚠ **에이전트가 끝낸 스레드는 그 차례가 끝날 때 알린다.** 마지막 답이 `thread.done` 뒤에 오기 때문이다. 알림에는 스레드 · 팀원 · 결과 줄 · 마지막 답
 *    (길면 줄인 것)을 싣고, 그 차례가 실패로 끝났으면 실패의 까닭을 싣는다. 사람이 「완료」를 누르면 그 자리에서 알린다.
 * ⚠ 알림은 채널 세션이 쉬고 있으면 곧바로 깨우고, 돌고 있으면 그 차례가 끝난 뒤 쌓인 알림을 한 차례로 넘긴다(`channel-session.ts`). 코디네이터가 끝낸
 *    스레드(코디네이터의 옛 스레드 세션)는 알리지 않는다. 그래서 깨우기의 고리가 서지 않는다.
 * ⚠ **일지는 색인이다.** 그날 일지(`.channel/요약/<날짜>.md`)에 때 · 스레드 제목(링크) · 끝낸 이 · 결과 · 그 스레드에 드라이브에 쓴 파일 한 줄만 쓰고
 *    모델을 부르지 않는다. 하루 끝 정리는 없다. 요약은 코디네이터가 평소 차례에서 고친다.
 * ⚠ **일지의 판은 끝낸 이가 쓴 것으로 남긴다.** 에이전트가 끝냈으면 그 세션, 사람이 끝냈으면 그 사람이다. 팀원 에이전트는 팀 공간에 쓰지 못하지만
 *    일지의 줄은 에이전트가 고른 글이 아니라 커널의 기록이라 드라이브의 판정을 지나지 않는다.
 */
/** 끝난 스레드를 일지와 알림으로 넘긴 기록 */
export interface ThreadRecord
{
    readonly info: ChannelInfo;
    readonly root: ChannelMessage;
    readonly closure: ThreadClosure;
    readonly title: string;
    /** 그 줄이 든 채널의 날짜 */
    readonly day: string;
    readonly digestPath: string;
    /** 일지에 더한 줄. 하루 상한을 넘어 더하지 못했으면 없다 */
    readonly added?: string;
    /** 코디네이터의 채널 세션에 넘긴 알림. 코디네이터가 없거나 코디네이터가 끝냈으면 없다 */
    readonly noted?: NoteDelivery;
}

type Timed = Timeline["events"][number];

const parsed = (text: string): unknown =>
{
    try
    {
        return JSON.parse(text);
    }
    catch
    {
        return undefined;
    }
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 그 사건들에서 os 서버의 `drive_write` 가 새 판을 쓴 파일 */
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

/** 세션의 마지막 차례(마지막 사람의 말부터 끝까지) */
const lastTurn = (events: ReadonlyArray<Timed>): ReadonlyArray<Timed> =>
{
    const starts = events.flatMap(({ event }, at) => (event.kind === "user.said" ? [at] : []));

    return events.slice(starts.at(-1) ?? 0);
};

/** 그 차례에서 `thread.done` 이 성공했는가 */
const doneIn = (events: ReadonlyArray<SessionEvent>): boolean =>
    events.some((event) => event.kind === "tool.called" && event.name === "mcp__os__thread_done" && events.some((each) => each.kind === "tool.returned" && each.toolUseId === event.toolUseId && !each.isError));

const CONFLICT_RETRIES = 3;

/** 그날 일지에 한 줄을 덧붙인다. 다른 스레드가 같은 때 덧붙여 판이 어긋나면 다시 읽고 붙인다. 더하지 못했으면 `undefined` 다 */
const appendToDigest = async (info: ChannelInfo, day: string, line: string, author: FileAuthor, config: KernelConfig, now: Date): Promise<string | undefined> =>
{
    const path = digestPath(day);

    for (let attempt = 0; attempt < CONFLICT_RETRIES; attempt += 1)
    {
        const existing = await readChannelFile(info.scope, path, config);
        const appended = appendDigestLine(existing?.content, line, day);

        if (appended.kind === "full")
        {
            return undefined;
        }

        const written = await writeChannelFile(info.scope, { path, content: appended.content, baseVersion: existing?.version ?? 0 }, author, config, now);

        if (written !== "conflict")
        {
            return written === "written" ? appended.added : undefined;
        }
    }

    return undefined;
};

/** 같은 파일의 여러 판은 마지막 판 하나로 적는다 */
const latestFiles = (files: ReadonlyArray<WrittenFile>): ReadonlyArray<WrittenFile> =>
    [...new Map(files.map((file) => [`${file.space}/${file.path}`, file] as const)).values()];

/** 끝난 스레드를 그날 일지에 한 줄로 쓰고 코디네이터의 채널 세션에 알린다 */
const finishThread = async (
    thread: { readonly info: ChannelInfo; readonly root: ChannelMessage },
    closure: ThreadClosure,
    end: { readonly agent: string; readonly by?: string; readonly reply?: string; readonly error?: string; readonly files: ReadonlyArray<WrittenFile>; readonly author: FileAuthor },
    config: KernelConfig,
    now: Date,
): Promise<ThreadRecord> =>
{
    const { info, root } = thread;
    const rhythm = await channelRhythm(info.scope, config);
    const title = threadTitle(root.text, info.roster.map((member) => member.name));
    const day = localDay(now, rhythm.timezone);
    const parts = { at: now, channel: info.key, title, agent: end.by ?? end.agent, href: threadHref(info.scope, root.id), files: latestFiles(end.files), failed: end.error !== undefined };
    const added = await appendToDigest(info, day, digestLine({ ...parts, result: closure.result }, rhythm.timezone), end.author, config, now);
    // ⚠ 알림의 줄에는 결과를 싣지 않는다. 결과는 알림의 칸(`result`)이 따로 들고 브리핑이 한 줄로 적는다
    const line = digestLine(parts, rhythm.timezone);
    const byCoordinator = closure.by.type === "instance" && closure.by.instanceId === info.coordinator?.instanceId;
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
        }, config);

    return { info, root, closure, title, day, digestPath: digestPath(day), ...(added === undefined ? {} : { added }), ...(noted === undefined ? {} : { noted }) };
};

/**
 * 스레드 세션의 차례가 끝났을 때 부른다(`turns.ts`). 그 차례에서 에이전트가 `thread.done` 으로 스레드를 끝냈으면 일지에 쓰고 코디네이터에게 알린다.
 * 중간 차례(끝내지 않은 차례) · 채널 스레드의 세션이 아닌 세션 · 장부에 그 배포가 끝낸 기록이 없는 차례는 `undefined` 다.
 */
export const recordThreadTurn = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<ThreadRecord | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread === undefined || thread.record.instanceId === undefined)
    {
        return undefined;
    }

    const { record, root, info } = thread;
    const timeline = await timelineOf(record, config);
    const last = lastTurn(timeline.events).map(({ event }) => event);
    const [closure] = doneIn(last) ? await config.store.listThreadClosures(config.tenantId, [root.id]) : [];

    if (closure === undefined || closure.by.type !== "instance" || closure.by.instanceId !== record.instanceId)
    {
        return undefined;
    }

    const ending = noteEnding(last);

    return finishThread(thread, closure, {
        agent: info.names.get(record.instanceId) ?? "에이전트",
        ...(ending === undefined ? {} : ending),
        files: writtenFiles(timeline.events.map(({ event }) => event)),
        author: { type: "session_actor", sessionId: record.id, instanceId: record.instanceId },
    }, config, now);
};

export type Completed =
    | { readonly kind: "completed"; readonly record: ThreadRecord }
    /** 없는 스레드이거나 볼 수 없는 채널이다 */
    | { readonly kind: "missing" }
    /** 그 채널의 구성원이 아니다. 완료는 코디네이터를 깨우므로 에이전트를 부르는 것과 같이 구성원만 누른다(12b) */
    | { readonly kind: "not-member" }
    /** 사람이 부르지 않았다 */
    | { readonly kind: "invalid" };

/**
 * 사람이 스레드 칸에서 「완료」를 눌러 스레드를 끝낸다. 장부에 끝남을 적고, 그 자리에서 일지에 쓰고 코디네이터에게 알린다. 알림의 마지막 답은 그 스레드에
 * 마지막으로 선 에이전트의 답이다. 이미 끝난 스레드면 이번 기록으로 바꾸고 다시 알린다.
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
        return { kind: "not-member" };
    }

    const info = root === undefined || standing === undefined ? undefined : await channelInfo(root.channel, config);
    const closure = root === undefined || info === undefined ? undefined : await config.store.closeThread(config.tenantId, { messageId, at: now.toISOString(), by: { type: "user", userId: person.userId }, result: "" });

    if (root === undefined || info === undefined || closure === undefined)
    {
        return { kind: "missing" };
    }

    const sessions = await config.store.listSessions(config.tenantId, { threadIds: [messageId] });
    const timelines = await Promise.all(sessions.map((record) => timelineOf(record, config)));
    const answered = (await threadLines(root, info, config)).filter((line) => line.role === "agent").at(-1);
    const full = answered?.text.trim() ?? "";
    const kept = clipTokens(full, NOTE_REPLY_LIMIT);
    const reply = kept.length < full.length ? `${kept}…(뒷부분 줄임)` : kept;

    return {
        kind: "completed",
        record: await finishThread({ info, root }, closure, {
            agent: answered?.who ?? person.name,
            by: person.name,
            ...(reply === "" ? {} : { reply }),
            files: timelines.flatMap((timeline) => writtenFiles(timeline.events.map(({ event }) => event))),
            author: { type: "user_actor", userId: person.userId },
        }, config, now),
    };
};

/** 끝난 스레드에 사람이 새 말을 남기면 다시 연다. 다시 열었으면 `true` 다 */
export const reopenThread = async (messageId: string, config: KernelConfig): Promise<boolean> =>
    personOf(config) === undefined ? false : config.store.reopenThread(config.tenantId, messageId);
