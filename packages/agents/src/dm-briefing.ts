import type { SessionEvent } from "@os-playground/session";

import type { Briefing } from "./channel-briefing";
import { roughTokens } from "./channel-memory";

/**
 * DM 과 DM 스레드의 브리핑(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * - DM 세션: 아직 전하지 않은 끝난 스레드의 알림(`channel.noted`)을 담는다.
 * - DM 스레드의 첫 턴: 어느 DM 에서 맡은 일인지와, 마치면 `thread.done` 으로 끝낸다는 것을 담는다.
 *
 * ⚠ **아직 전하지 않은 알림은 마지막 사람의 메시지 뒤에 쌓인 것이다.** 채널 세션은 마지막 브리핑 뒤로 세지만, 브리핑은 실물 턴에만 서서 재생에서는
 *    알림이 항상 남고 실행하기가 되풀이된다. 사람의 메시지(실행하는 말 포함)가 든 턴은 그 앞의 알림을 브리핑으로 받는다.
 */
type Note = Extract<SessionEvent, { kind: "channel.noted" }>;

export const dmPendingNotes = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<Note> =>
{
    const lastSaid = events.map((event) => event.kind).lastIndexOf("user.said");

    return events.slice(lastSaid + 1).filter((event): event is Note => event.kind === "channel.noted");
};

export interface DmBriefingInput
{
    /** DM 스레드의 턴이면 그 스레드 */
    readonly thread?: { readonly title: string; readonly agent: string; readonly first: boolean };
    readonly notes: ReadonlyArray<SessionEvent>;
    readonly tools: ReadonlyArray<string>;
}

const noteLines = (note: SessionEvent): ReadonlyArray<string> =>
    note.kind !== "channel.noted"
        ? []
        : [
            `- ${note.line}${note.by === undefined ? ` · ${note.agent}` : ` · ${note.by} 님이 완료`}`,
            ...(note.result === undefined ? [] : [`  결과: ${note.result}`]),
            ...(note.reply === undefined ? [] : [`  마지막 답: ${note.reply}`]),
            ...(note.error === undefined ? [] : [`  실패: ${note.error}`]),
        ];

/** 그 턴에 붙일 브리핑. 담을 것이 없으면 `undefined` 다 */
export const composeDmBriefing = (input: DmBriefingInput): Briefing | undefined =>
{
    const thread = input.thread?.first === true
        ? [
            `## 스레드`,
            `이 세션은 ${input.thread.agent}와 사람의 DM 에서 연 스레드 「${input.thread.title}」다. 이 스레드의 일만 한다.`,
            "맡은 일을 마치면 mcp__os__thread_done 으로 결과 한두 줄을 남겨 끝낸다. 결과는 DM 에 알림으로 간다. 사람에게 되묻거나 아직 하는 중이면 호출하지 않는다.",
        ]
        : [];
    const notes = input.notes.length === 0 ? [] : ["## 끝난 스레드", ...input.notes.flatMap(noteLines), "필요하면 결과를 DM 에서 한두 줄로 알린다."];

    if (thread.length === 0 && notes.length === 0)
    {
        return undefined;
    }

    const text = [...thread, ...notes].join("\n");

    return { mode: "dm", text, tokens: roughTokens(text), cut: [] };
};
