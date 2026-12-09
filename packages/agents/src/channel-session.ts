import type { ChannelInbound, Relay, SessionEvent } from "@os-playground/session";

import type { ChannelScope } from "./channel";
import { clipTokens } from "./channel-memory";

/**
 * 코디네이터의 채널 세션(10c-5). 채널마다 하나이고 날마다 끊지 않는다. 길어지면 SDK 의 압축에 맡긴다
 * (`docs/decisions/2026-11-05-채널의-컨텍스트는-코디네이터와-멘션-스레드로-짠다.md` 「다시 정한 것 2」).
 *
 * - **코디네이터에게 가는 말은 모두 이 세션으로 온다.** 사람이 채널에 남긴 말(`inbound`)과 스레드의 에이전트가 보낸 메시지(`coordinator.send`)이다.
 *   답은 이 세션(프로젝트의 가운데)에만 서고 어느 스레드에도 서지 않는다(2026-12-09, 뿌리 메시지 층을 걷으며 정했다).
 * - **스레드의 턴이 끝나면 알림(`channel.noted`)이 곧바로 이 세션에 닿는다.** 스레드의 에이전트가 끝나면 코디네이터에게 알림이 가고 그 알림에
 *   그 에이전트의 마지막 답이 실린다(Claude Code 의 agent teams 에서 teammate 가 끝나면 lead 에게 알림이 가는 모양을 따랐다). 쉬고 있으면 그
 *   알림으로 실행하고, 실행되고 있으면 그 턴이 끝난 뒤 쌓인 알림을 한 차례로 넘긴다(`wakesNow`). 시간으로 모으지 않는다.
 * - 압축 뒤 첫 턴은 요약과 최근 일지 줄을 다시 받아 채널의 상태를 되찾는다(`compactedSince`).
 *
 * ⚠ 아직 어느 턴에도 실리지 않은 알림은 마지막 브리핑(`channel.briefed`) 뒤에 쌓인 것이다. 브리핑을 지은 턴이 그 앞의 알림을 모두 받는다.
 */
type Note = Extract<SessionEvent, { kind: "channel.noted" }>;

/**
 * 그 채널에서 코디네이터를 멘션하는 이름. 프로젝트 채널은 코디네이터다(2026-11-06 에 「진행 담당」을 「코디네이터」로 바꿨고,
 * 팀 채널의 「팀 코디네이터」는 2026-11-20 에 팀과 함께 걷었다).
 */
export const channelRole = (_kind: ChannelScope["kind"]): string => "코디네이터";

/** 채널 세션의 제목. 「가을 캠페인 · 코디네이터」다. 채널마다 하나라 날짜를 넣지 않는다 */
export const channelSessionName = (name: string, kind: ChannelScope["kind"]): string => `${name} · ${channelRole(kind)}`;

/** 턴을 연 말에서 출처를 읽는 칸 */
export interface Opening
{
    readonly relay?: Relay;
    readonly inbound?: ChannelInbound;
}

/** 마지막 브리핑 뒤의 이벤트. 브리핑이 없으면 모두다 */
const sinceBriefing = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<SessionEvent> =>
{
    let last = -1;

    events.forEach((event, index) =>
    {
        if (event.kind === "channel.briefed")
        {
            last = index;
        }
    });

    return events.slice(last + 1);
};

/** 아직 어느 턴의 브리핑에도 실리지 않은 알림 */
export const pendingNotes = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Note> =>
    sinceBriefing(events).filter((event): event is Note => event.kind === "channel.noted");

const COMPACT_HOOKS: ReadonlySet<string> = new Set(["PreCompact", "PostCompact"]);

/**
 * 마지막 브리핑 뒤에 SDK 가 대화를 압축했는가. 압축하면 SDK 가 `PreCompact` · `PostCompact` 훅을 호출하고 `compact_boundary` 시스템 메시지를 낸다
 * (SDK 0.3.318 의 타입). 실물 녹화로는 아직 보지 못해 셋 가운데 하나만 와도 압축으로 본다.
 */
export const compactedSince = (events: ReadonlyArray<SessionEvent>): boolean => sinceBriefing(events).some(isCompaction);

/** SDK 가 대화를 압축했다는 이벤트인가(`PreCompact` · `PostCompact` 훅, `compact_boundary`). 메모리의 고정(`memory-snapshot.ts`)도 같이 쓴다 */
export const isCompaction = (event: SessionEvent): boolean =>
    (event.kind === "hook" && COMPACT_HOOKS.has(event.name)) || (event.kind === "sdk.other" && event.subtype === "compact_boundary");

/** 알림이 닿았을 때 지금 실행할지. 쉬고 있고 대기열이 비었고 쌓인 알림이 있을 때만이다. 대기열의 다음 턴은 알림을 브리핑으로 함께 받는다 */
export const wakesNow = (state: { readonly running: boolean; readonly queued: number; readonly pending: number }): boolean =>
    !state.running && state.queued === 0 && state.pending > 0;

/** 알림에 싣는 마지막 답의 상한(어림 토큰) */
export const NOTE_REPLY_LIMIT = 200;

const CLIPPED = "…(뒷부분 줄임)";

/**
 * 끝난 턴(마지막 사람의 메시지부터 끝까지의 이벤트)이 알림에 실을 것. 답으로 끝났으면 그 턴에 쓴 글(길면 줄인다), 실패했으면 그 이유이다. 답도 실패도
 * 없이 끝났으면(멈춤 · 빈 답) `undefined` 라 알리지 않는다.
 */
/**
 * 그 턴에 에이전트가 쓴 글 모두(2026-11-17). 답을 여러 메시지로 나눠 쓰면 SDK 의 결과(`result`)는 마지막 메시지뿐이라, 코디네이터가 받은 알림에서
 * 앞의 내용이 빠졌다(`docs/findings.md`). 하위 에이전트의 글은 빼고, 같은 메시지 조각은 마지막 것이 정본이다. 쓴 글이 없으면 결과를 쓴다
 */
export const turnReply = (turn: ReadonlyArray<SessionEvent>, result: string): string =>
{
    const pieces = new Map<string, string>();

    for (const event of turn)
    {
        if (event.kind === "assistant.text" && event.parentToolUseId === undefined)
        {
            pieces.set(`${event.messageId}:${event.index}`, event.text.trim());
        }
    }

    const written = [...pieces.values()].filter((piece) => piece !== "").join("\n\n");

    return written === "" ? result.trim() : written;
};

export const noteEnding = (turn: ReadonlyArray<SessionEvent>): { readonly reply: string } | { readonly error: string } | undefined =>
{
    const end = [...turn].reverse().find((event) => event.kind === "session.finished" || event.kind === "session.failed" || event.kind === "turn.interrupted");

    if (end?.kind === "session.failed")
    {
        return { error: end.message };
    }

    if (end?.kind !== "session.finished")
    {
        return undefined;
    }

    const text = end.isError ? (end.result ?? "").trim() : turnReply(turn, end.result ?? "");

    if (end.isError)
    {
        return { error: text === "" ? end.subtype : text };
    }

    if (text === "")
    {
        return undefined;
    }

    const kept = clipTokens(text, NOTE_REPLY_LIMIT);

    return { reply: kept.length < text.length ? `${kept.trimEnd()}${CLIPPED}` : text };
};
