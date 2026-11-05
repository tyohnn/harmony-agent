import { appendDigest, digestPath, latestRunIn, localDay, SUMMARY_PATH, threadDocument, threadFilePath, threadTitle, type ChannelMessage, type DriveFile, type FileAuthor, type FinishedTurn, type SessionRecord, type WrittenFile } from "@os-playground/agents";
import type { SessionEvent, TurnOptions } from "@os-playground/session";

import { allChannels, channelRhythm, PERSON, readChannelFile, sessionLines, threadOfSession, threadSessions, timelineOf, writeChannelFile, type ChannelInfo, type Timeline } from "./channel-context";
import { type KernelConfig } from "./config";
import { wakeByEvent, type EventResult, type WakeEvent } from "./wake";

/**
 * 채널 요약의 층을 쌓고 코디네이터를 깨운다(10c). 스레드의 차례가 끝날 때마다 커널이 그날 일지와 스레드 파일을 쓰고 그 채널의 코디네이터를
 * 깨워 `summary.update` 로 요약을 고치게 하며, 하루 한 번 코디네이터를 깨워 그날 일지를 정리하게 한다
 * (`docs/decisions/2026-11-05-시스템-도구는-SDK-의-프로세스-안-MCP-서버로-붙이고-채널-요약은-드라이브에-둔다.md` 3번).
 *
 * ⚠ **일지와 스레드 파일은 커널이 사건에서 옮겨 쓴다.** 판의 쓴 이는 그 스레드의 세션(배포 없는 코디네이터 v0 이면 창의 사람)이다.
 *    팀원 에이전트는 팀 공간에 쓰지 못하지만 이 둘은 에이전트가 고른 글이 아니라 그 세션의 기록이라 드라이브의 판정을 지나지 않는다.
 *    요약(`.channel/요약.md`)은 코디네이터만 드라이브 API 로 쓴다.
 * ⚠ **깨우기는 8단계의 `wakeByEvent` 다.** 사건 번호(`channel/<채널>/thread/<세션>/<차례>` · `channel/<채널>/daily/<날짜>`)가 같으면
 *    한 번만 깨우고, 늘 새 세션을 연다. 마지막 세션을 이으면 그 세션이 스레드 세션일 때 끝날 때마다 다시 깨우는 고리가 선다.
 *    재료는 첨부 파일(`thread-finished.json` · `daily-digest.json`)로 붙이고 말은 늘 같아서 재생이 같은 말로 녹취를 찾는다.
 * ⚠ 코디네이터가 없는 채널은 일지와 스레드 파일만 쓰고 깨우지 않는다. 그날 일지가 없는 채널은 하루 끝에 깨우지 않는다.
 * ⚠ 주간 묶음(`요약/<연도>-W<주>.md`)은 아직 없다.
 */
export const THREAD_FINISHED_TEXT = [
    "채널 스레드의 차례 하나가 끝났다. 붙인 thread-finished.json 에 채널 번호 · 스레드 · 오늘 일지에 더한 줄 · 지금 요약이 있다.",
    "mcp__os__summary_update 로 그 채널의 요약(.channel/요약.md)을 통째로 고쳐 쓴다. 요약에는 목표 · 진행 중인 일 · 결정 · 열린 질문 · 최근 스레드의 한 줄 색인(스레드 파일 경로)만 2천 토큰 안에서 두고, 덧붙이지 말고 고쳐 쓴다.",
].join("\n");

export const DAILY_TEXT = [
    "채널의 하루가 끝났다. 붙인 daily-digest.json 에 채널 번호 · 오늘 일지 · 지금 요약이 있다.",
    "1) 오늘 일지를 mcp__os__drive_write 로 같은 경로에 정리한다. 겹친 줄은 합치고, 정한 것과 남은 일을 위로 올린다.",
    "2) mcp__os__summary_update 로 요약에서 끝난 일을 빼 일지에만 남기고, 최근 며칠의 일지 색인을 고친다.",
].join("\n");

/** 스레드의 차례가 끝나 코디네이터를 깨우는 사건의 번호 */
export const threadWakeId = (channel: string, sessionId: string, turn: number): string => `channel/${channel}/thread/${sessionId}/${turn}`;

/** 채널의 하루가 끝나 코디네이터를 깨우는 사건의 번호 */
export const dailyWakeId = (channel: string, day: string): string => `channel/${channel}/daily/${day}`;

/** 채널이 깨운 사건. `channel` 은 채널의 글(`team:<번호>` · `project:<번호>`)이다 */
export type ChannelWake =
    | { readonly kind: "thread"; readonly channel: string; readonly sessionId: string; readonly turn: number }
    | { readonly kind: "daily"; readonly channel: string; readonly day: string };

const WAKE_ID = /^channel\/((?:team|project):[^\s:/]+)\/(?:thread\/([^/]+)\/(\d+)|daily\/([^/]+))$/;

/** 사건 번호를 채널이 깨운 사건으로 읽는다. 채널이 깨운 사건이 아니면 `undefined` 다 */
export const channelWakeOf = (eventId: string): ChannelWake | undefined =>
{
    const [, channel, sessionId, turn, day] = WAKE_ID.exec(eventId) ?? [];

    if (channel === undefined)
    {
        return undefined;
    }

    return sessionId !== undefined && turn !== undefined ? { kind: "thread", channel, sessionId, turn: Number(turn) } : day === undefined ? undefined : { kind: "daily", channel, day };
};

/** 끝난 차례 하나를 쓴 기록 */
export interface ThreadRecord
{
    readonly info: ChannelInfo;
    readonly root: ChannelMessage;
    readonly session: SessionRecord;
    /** 그 세션에서 끝난 차례의 차례 번호(0 부터) */
    readonly turn: number;
    readonly title: string;
    readonly day: string;
    readonly digestPath: string;
    readonly threadPath: string;
    /** 일지에 더한 글. 하루 상한을 넘어 더하지 못했으면 없다 */
    readonly added?: string;
    readonly summary?: DriveFile;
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

/** 세션의 마지막 차례(마지막 사람의 말부터 끝까지)와 그 차례 번호 */
const lastTurn = (events: ReadonlyArray<Timed>): { readonly index: number; readonly events: ReadonlyArray<Timed> } =>
{
    const starts = events.flatMap(({ event }, at) => (event.kind === "user.said" ? [at] : []));
    const start = starts.at(-1) ?? 0;

    return { index: Math.max(starts.length - 1, 0), events: events.slice(start) };
};

/** 채널 공간에 쓴 이. 배포가 연 세션이면 그 세션, 사람이 연 세션이면 연 사람이다. 둘 다 아니면(12단계 전의 사람의 세션) 쓰지 않는다 */
const authorOf = (session: SessionRecord): FileAuthor | undefined =>
    session.instanceId !== undefined
        ? { type: "session_actor", sessionId: session.id, instanceId: session.instanceId }
        : session.openedBy === undefined ? undefined : { type: "user_actor", userId: session.openedBy };

const CONFLICT_RETRIES = 3;

/** 그날 일지에 차례 하나를 덧붙인다. 다른 스레드가 같은 때 덧붙여 판이 어긋나면 다시 읽고 붙인다 */
const appendToDigest = async (info: ChannelInfo, path: string, turn: FinishedTurn, day: string, timezone: string, author: FileAuthor, config: KernelConfig, now: Date): Promise<string | undefined> =>
{
    for (let attempt = 0; attempt < CONFLICT_RETRIES; attempt += 1)
    {
        const existing = await readChannelFile(info.scope, path, config);
        const appended = appendDigest(existing?.content, turn, day, timezone);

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

/**
 * 스레드 세션의 마지막 차례를 그날 일지와 스레드 파일에 쓴다. 채널 스레드의 세션이 아니거나 마지막 차례가 답 없이 끝났으면(실패 ·
 * 멈춤) `undefined` 다.
 */
export const writeThreadRecord = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<ThreadRecord | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread === undefined)
    {
        return undefined;
    }

    const { record, root, info } = thread;
    const timeline = await timelineOf(record, config);
    const last = lastTurn(timeline.events);
    const finished = [...last.events].reverse().map(({ event }) => event).find((event) => event.kind === "session.finished");
    const asked = last.events.map(({ event }) => event).find((event) => event.kind === "user.said");

    if (finished?.kind !== "session.finished")
    {
        return undefined;
    }

    const rhythm = await channelRhythm(info.scope, config);
    const names = info.roster.map((member) => member.name);
    const title = threadTitle(root.text, names);
    const threadPath = threadFilePath(localDay(new Date(root.at), rhythm.timezone), title);
    const day = localDay(now, rhythm.timezone);
    const path = digestPath(day);
    const author = authorOf(record);

    if (author === undefined)
    {
        return undefined;
    }

    const turn: FinishedTurn = {
        at: now,
        agent: record.instanceId === undefined ? "코디네이터" : (info.names.get(record.instanceId) ?? "에이전트"),
        title,
        asked: asked?.kind === "user.said" ? asked.text : "",
        result: finished.result ?? "",
        failed: finished.isError,
        files: writtenFiles(last.events.map(({ event }) => event)),
        threadPath,
    };
    const added = await appendToDigest(info, path, turn, day, rhythm.timezone, author, config, now);
    const timelines = await Promise.all((await threadSessions(root.id, config)).map((each) => (each.id === record.id ? timeline : timelineOf(each, config))));
    const lines = timelines.flatMap((each) => sessionLines(each, root, info)).sort((left, right) => left.at.localeCompare(right.at));
    const files = timelines.flatMap((each) => writtenFiles(each.events.map(({ event }) => event)));

    await writeChannelFile(info.scope, { path: threadPath, content: threadDocument({ title, channel: { key: info.key, name: info.name }, messageId: root.id, root: { at: root.at, who: info.names.get(root.author.type === "user" ? root.author.userId : root.author.instanceId) ?? PERSON, role: "root", text: root.text }, lines, files, timezone: rhythm.timezone }) }, author, config, now);

    const summary = await readChannelFile(info.scope, SUMMARY_PATH, config);

    return { info, root, session: record, turn: last.index, title, day, digestPath: path, threadPath, ...(added === undefined ? {} : { added }), ...(summary === undefined ? {} : { summary }) };
};

const summaryOf = (summary: DriveFile | undefined): Readonly<Record<string, unknown>> | null =>
    summary === undefined ? null : { path: SUMMARY_PATH, version: summary.version, content: summary.content };

/** 스레드의 차례가 끝나 코디네이터를 깨우는 사건. 말은 늘 같고 재료는 `thread-finished.json` 으로 붙는다 */
export const threadFinishedWake = (record: ThreadRecord, options?: TurnOptions): WakeEvent => ({
    id: threadWakeId(record.info.key, record.session.id, record.turn),
    text: THREAD_FINISHED_TEXT,
    target: "new_session",
    attachment: "thread-finished",
    ...(options === undefined ? {} : { options }),
    body: JSON.stringify({
        channel: record.info.key,
        name: record.info.name,
        thread: {
            messageId: record.root.id,
            title: record.title,
            agent: record.session.instanceId === undefined ? "코디네이터" : (record.info.names.get(record.session.instanceId) ?? "에이전트"),
            file: record.threadPath,
        },
        digest: { path: record.digestPath, added: record.added ?? null },
        summary: summaryOf(record.summary),
    }),
});

export interface RecordedTurn
{
    readonly record: ThreadRecord;
    /** 코디네이터를 깨운 결과. 코디네이터가 없는 채널이면 없다 */
    readonly woke?: EventResult;
}

/** 스레드 세션의 차례가 끝났을 때 부른다. 일지와 스레드 파일을 쓰고 그 채널의 코디네이터를 깨운다 */
export const recordThreadTurn = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<RecordedTurn | undefined> =>
{
    const record = await writeThreadRecord(sessionId, config, now);
    const coordinator = record?.info.coordinator;

    if (record === undefined)
    {
        return undefined;
    }

    return coordinator === undefined ? { record } : { record, woke: await wakeByEvent(coordinator.instanceId, threadFinishedWake(record), config, now) };
};

/** 하루 끝에 코디네이터를 깨우는 사건. 그날 일지와 지금 요약을 `daily-digest.json` 으로 붙인다 */
export const dailyWake = (info: ChannelInfo, day: string, digest: DriveFile, summary: DriveFile | undefined, options?: TurnOptions): WakeEvent => ({
    id: dailyWakeId(info.key, day),
    text: DAILY_TEXT,
    target: "new_session",
    attachment: "daily-digest",
    ...(options === undefined ? {} : { options }),
    body: JSON.stringify({ channel: info.key, name: info.name, day, digest: { path: digestPath(day), version: digest.version, content: digest.content }, summary: summaryOf(summary) }),
});

/** 일정이 지금 돌 시각을 얼마나 늦게까지 받는가. 배포의 일정과 같다 */
const GRACE_MS = 90_000;

export interface DailyWake
{
    readonly channel: string;
    readonly day: string;
    readonly result: EventResult;
}

/**
 * 하루 한 번 깨운다. 코디네이터가 있는 채널마다 그 채널의 일정(`.channel/설정.json`, 없으면 서울의 밤 11시 50분)에서 지금 돌 시각을
 * 찾고, 그날 일지가 있으면 코디네이터를 깨운다. 서버 안의 시계(`scheduler.ts`)가 배포의 `tick` 과 함께 부른다.
 */
export const tickChannelDays = async (config: KernelConfig, now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<DailyWake>> =>
{
    const woken: Array<DailyWake> = [];

    for (const info of await allChannels(config))
    {
        const rhythm = info.coordinator === undefined ? undefined : await channelRhythm(info.scope, config);
        const due = rhythm?.daily === undefined ? undefined : latestRunIn(rhythm.daily, new Date(now.getTime() - graceMs), now);

        if (info.coordinator === undefined || rhythm === undefined || due === undefined)
        {
            continue;
        }

        const day = localDay(due, rhythm.timezone);
        const digest = await readChannelFile(info.scope, digestPath(day), config);

        if (digest !== undefined)
        {
            const summary = await readChannelFile(info.scope, SUMMARY_PATH, config);

            woken.push({ channel: info.key, day, result: await wakeByEvent(info.coordinator.instanceId, dailyWake(info, day, digest, summary), config, now) });
        }
    }

    return woken;
};
