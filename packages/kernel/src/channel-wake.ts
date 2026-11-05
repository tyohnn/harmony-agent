import { appendDigestLine, channelDay, digestLine, digestPath, latestRunIn, localDay, threadHref, threadTitle, type ChannelMessage, type FileAuthor, type RunOutcome, type SessionRecord, type WrittenFile } from "@os-playground/agents";
import type { SessionEvent, TurnOptions } from "@os-playground/session";

import { allChannels, channelRhythm, readChannelFile, threadOfSession, timelineOf, writeChannelFile, type ChannelInfo, type Timeline } from "./channel-context";
import { sendToDay } from "./channel-session";
import type { KernelConfig } from "./config";
import { wakeByEvent, type EventResult } from "./wake";

/**
 * 채널의 하루(10c-4). 스레드의 차례가 끝나면 커널이 그날 일지에 한 줄만 덧붙이고, 하루가 끝나면 그날 일지를 정리하는 차례를 코디네이터의
 * 채널 세션에 보낸다(`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것」).
 *
 * ⚠ **스레드가 끝나도 코디네이터를 깨우지 않는다.** 그날 일지(`.channel/요약/<날짜>.md`)에 때 · 스레드 제목(링크) · 에이전트 · 그 차례에
 *    드라이브에 쓴 파일 한 줄만 쓰고 모델을 부르지 않는다. 스레드의 상세는 장부의 메시지가 원본이라 스레드 파일도 쓰지 않는다. 스레드의
 *    결과로 남길 파일은 그 스레드의 에이전트가 드라이브 도구로 쓴다.
 * ⚠ **일지의 판은 그 스레드의 세션이 쓴 것으로 남긴다.** 팀원 에이전트는 팀 공간에 쓰지 못하지만 일지의 줄은 에이전트가 고른 글이 아니라
 *    세션의 기록이라 드라이브의 판정을 지나지 않는다. 요약(`.channel/요약.md`)은 코디네이터만 `summary.update` 로 쓴다.
 * ⚠ **하루 끝 정리는 그날 채널 세션의 마지막 차례다.** 깨우기는 8단계의 `wakeByEvent` 로 실행을 먼저 잡고(사건 번호
 *    `channel/<채널>/daily/<날짜>`, 하루 한 번), 말은 채널 세션(`channel-session.ts`)이 받는다. 그날 채널 세션이 있으면 잇고 없으면 연다.
 *    말은 늘 같아서 재생이 같은 말로 녹취를 찾고, 재료(채널 · 요약 · 그날 일지)는 브리핑이 싣는다.
 * ⚠ 채널 세션이 끝나도 아무것도 다시 깨우지 않는다. 그래서 깨우기의 고리가 서지 않는다.
 * ⚠ 그날 일지가 없는 채널과 코디네이터가 없는 채널은 하루 끝에 깨우지 않는다. 주간 묶음(`요약/<연도>-W<주>.md`)은 아직 없다.
 */
export const DAILY_TEXT = [
    "채널의 하루가 끝났다. 브리핑의 그날 일지를 읽고 mcp__os__summary_update 로 그 채널의 요약(.channel/요약.md)을 통째로 고쳐 쓴다.",
    "요약에는 목표 · 진행 중인 일 · 결정 · 열린 질문과 최근 며칠의 일지 색인만 2천 토큰 안에서 두고, 끝난 일은 빼서 일지에만 남긴다. 스레드의 상세가 필요하면 일지의 링크에 있는 thread 번호로 mcp__os__channel_read 를 부른다.",
].join("\n");

/** 채널의 하루가 끝나 코디네이터의 채널 세션을 깨우는 사건의 번호 */
export const dailyWakeId = (channel: string, day: string): string => `channel/${channel}/daily/${day}`;

/** 끝난 차례 하나를 일지에 쓴 기록 */
export interface ThreadRecord
{
    readonly info: ChannelInfo;
    readonly root: ChannelMessage;
    readonly session: SessionRecord;
    readonly title: string;
    /** 그 줄이 든 채널의 날짜 */
    readonly day: string;
    readonly digestPath: string;
    /** 일지에 더한 줄. 하루 상한을 넘어 더하지 못했으면 없다 */
    readonly added?: string;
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

/** 일지에 쓴 이. 배포가 연 세션이면 그 세션, 사람이 연 세션이면 연 사람이다. 둘 다 아니면(12단계 전의 사람의 세션) 쓰지 않는다 */
const authorOf = (session: SessionRecord): FileAuthor | undefined =>
    session.instanceId !== undefined
        ? { type: "session_actor", sessionId: session.id, instanceId: session.instanceId }
        : session.openedBy === undefined ? undefined : { type: "user_actor", userId: session.openedBy };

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

/**
 * 스레드 세션의 차례가 끝났을 때 부른다. 마지막 차례를 그날 일지에 한 줄로 쓴다. 채널 스레드의 세션이 아니거나 마지막 차례가 답 없이
 * 끝났으면(녹취가 없음 · 멈춤) `undefined` 다. 모델을 부르지 않고 아무도 깨우지 않는다.
 */
export const recordThreadTurn = async (sessionId: string, config: KernelConfig, now: Date = new Date()): Promise<ThreadRecord | undefined> =>
{
    const thread = await threadOfSession(sessionId, config);

    if (thread === undefined)
    {
        return undefined;
    }

    const { record, root, info } = thread;
    const last = lastTurn((await timelineOf(record, config)).events).map(({ event }) => event);
    const finished = [...last].reverse().find((event) => event.kind === "session.finished");
    const author = authorOf(record);

    if (finished?.kind !== "session.finished" || author === undefined)
    {
        return undefined;
    }

    const rhythm = await channelRhythm(info.scope, config);
    const title = threadTitle(root.text, info.roster.map((member) => member.name));
    const day = channelDay(now, rhythm);
    const line = digestLine({
        at: now,
        channel: info.key,
        title,
        agent: record.instanceId === undefined ? "코디네이터" : (info.names.get(record.instanceId) ?? "에이전트"),
        href: threadHref(info.scope, root.id),
        files: writtenFiles(last),
        failed: finished.isError,
    }, rhythm.timezone);
    const added = await appendToDigest(info, day, line, author, config, now);

    return { info, root, session: record, title, day, digestPath: digestPath(day), ...(added === undefined ? {} : { added }) };
};

const NO_DAY_SESSION: RunOutcome = { error: { type: "session_create_error", message: "채널 세션을 열지 못했어요. 코디네이터의 배포가 남아 있는지 확인해 주세요." } };

/**
 * 그날을 정리하는 차례를 그날 채널 세션에 보낸다. 실행은 웹훅 실행이고 사건 번호가 채널 · 날짜라 하루 한 번만 잡힌다. 코디네이터가 없는
 * 채널이면 `undefined` 다.
 */
export const closeChannelDay = async (info: ChannelInfo, day: string, config: KernelConfig, now: Date = new Date(), options?: TurnOptions): Promise<EventResult | undefined> =>
{
    const coordinator = info.coordinator;

    if (coordinator === undefined)
    {
        return undefined;
    }

    return wakeByEvent(coordinator.instanceId, {
        id: dailyWakeId(info.key, day),
        text: DAILY_TEXT,
        body: "",
        ...(options === undefined ? {} : { options }),
        deliver: async (message) =>
        {
            const sent = await sendToDay(info, day, message, config);

            return sent.kind === "missing" ? NO_DAY_SESSION : { sessionId: sent.sessionId };
        },
    }, config, now);
};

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
 * 찾고, 그날 일지가 있으면 그날 채널 세션에 정리하는 차례를 보낸다. 서버 안의 시계와 배포한 서버의 시계 창구(`scheduler.ts`)가 조직마다
 * 시스템(`channel-day`)으로 부른다(`eachTenant`).
 */
export const tickChannelDays = async (config: KernelConfig, now: Date = new Date(), graceMs: number = GRACE_MS): Promise<ReadonlyArray<DailyWake>> =>
{
    const woken: Array<DailyWake> = [];

    for (const info of await allChannels(config))
    {
        const rhythm = info.coordinator === undefined ? undefined : await channelRhythm(info.scope, config);
        const due = rhythm?.daily === undefined ? undefined : latestRunIn(rhythm.daily, new Date(now.getTime() - graceMs), now);
        const day = due === undefined || rhythm === undefined ? undefined : localDay(due, rhythm.timezone);
        const digest = day === undefined ? undefined : await readChannelFile(info.scope, digestPath(day), config);
        const result = day === undefined || digest === undefined ? undefined : await closeChannelDay(info, day, config, now);

        if (day !== undefined && result !== undefined)
        {
            woken.push({ channel: info.key, day, result });
        }
    }

    return woken;
};
