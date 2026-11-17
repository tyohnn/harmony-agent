import { randomUUID } from "node:crypto";

import {
    audienceOf,
    captureText,
    channelOfSpace,
    fileOriginRef,
    isMemoryPath,
    isTextMedia,
    speakerOriginRef,
    turnOriginRef,
    type CaptureKind,
    type CapturedLine,
    type FileVersion,
    type MemoryCapture,
    type SessionSeat,
    type SpaceScope,
} from "@os-playground/agents";
import { speakerOf, type SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";
import { WAKE_TEXT, sameSaid } from "./wake-text";

/**
 * 메모리의 날것을 쌓는다(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`). 정리는 시계가 호출하는
 * 정리기(`memory-compile.ts`)가 따로 한다.
 *
 * ⚠ **배포가 연 세션의 끝난 턴만 쌓는다.** 멈춘 턴과 실패한 턴, 배포 없이 연 세션(클로드 코드를 그대로 따라 만든 세션)은 쌓지 않는다.
 * ⚠ **청중은 그 세션이 선 자리(`audienceOf(seat)`)다.** 정리기가 쓸 수 있는 자리의 상한이 된다.
 * ⚠ **사람마다 나눈다**(2026-11-08). 채널 턴에서 말한 사람마다 그 사람의 몫(말과 답)을 청중이 그 사람 하나인 날것으로 따로 쌓아 그 사람의 DM 범위에 정리한다.
 *    사람 없이 연 실행은 쌓지 않는다. 정리기는 에이전트 공간에 쓰지 않는다.
 * ⚠ **코디네이터를 실행하는 말(`WAKE_TEXT`)로 연 턴은 쌓지 않는다**(2026-11-06 실물 시험). 일을 시키는 문구와 진행 경과라 정리기가 지식처럼 적었다.
 * ⚠ 쌓지 못해도 턴은 그대로 간다. 호출하는 쪽이 실패를 서버 기록에만 남긴다.
 * ⚠ 녹화 재생에서도 쌓는다. 정리기가 실물 모드에서만 실행되므로 토큰을 쓰지 않는다.
 */

/** 그 턴의 말과 답. 사람의 메시지(`user.said`)와 답의 정본(`assistant.text`, 하위 에이전트의 답은 뺀다)이다 */
export const turnLines = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<CapturedLine> =>
    events.flatMap((event): ReadonlyArray<CapturedLine> =>
    {
        switch (event.kind)
        {
            case "user.said":
                return [{ who: "user", text: event.text }];
            case "assistant.text":
                return event.parentToolUseId === undefined ? [{ who: "agent", text: event.text }] : [];
            default:
                return [];
        }
    });

/** 날것으로 쌓을 턴. 커널의 살아 있는 세션에서 선택한다 */
export interface TurnToCapture
{
    readonly sessionId: string;
    readonly seat: SessionSeat;
    /** 그 세션을 연 배포. 배포 없이 연 세션은 쌓지 않는다 */
    readonly instanceId?: string;
    /** 그 턴의 이벤트 */
    readonly events: ReadonlyArray<SessionEvent>;
    /** 몇 번째 차례인지(0 부터) */
    readonly turn: number;
    /** 그 턴에 스레드가 끝났다 */
    readonly closed: boolean;
}

/** 그 턴에서 말한 사람 하나의 몫. 그 사람의 메시지와 에이전트의 답이다. 다른 사람의 메시지는 넣지 않는다 */
const linesOf = (events: ReadonlyArray<SessionEvent>, userId: string): ReadonlyArray<CapturedLine> =>
    events.flatMap((event): ReadonlyArray<CapturedLine> =>
    {
        switch (event.kind)
        {
            case "user.said":
                return event.relay === undefined && speakerOf(event)?.userId === userId ? [{ who: "user", text: event.text }] : [];
            case "assistant.text":
                return event.parentToolUseId === undefined ? [{ who: "agent", text: event.text }] : [];
            default:
                return [];
        }
    });

/** 그 턴에서 사람으로 말한 이들. 에이전트가 전한 말(`relay`)은 사람이 아니다 */
const speakersOf = (events: ReadonlyArray<SessionEvent>): ReadonlyArray<string> =>
    [...new Set(events.flatMap((event) => (event.kind === "user.said" && event.relay === undefined ? [speakerOf(event)?.userId ?? ""] : [])).filter((userId) => userId !== ""))];

const kindOf = (seat: SessionSeat, closed: boolean): CaptureKind | undefined =>
{
    const audience = audienceOf(seat);

    switch (audience.kind)
    {
        case "channel":
            return closed ? "thread_closed" : "thread_turn";
        case "person":
            return "dm_turn";
        case "org":
            // ⚠ 사람 없이 연 실행은 쌓지 않는다(2026-11-08). 정리기가 에이전트 공간에 쓰지 않으므로 쓸 범위가 없다
            return undefined;
    }
};

/** 턴 하나를 날것으로 쌓는다. 쌓았으면 그 날것을, 쌓을 것이 없거나 이미 쌓았으면 `undefined` 를 돌려준다 */
export const captureTurn = async (turn: TurnToCapture, config: KernelConfig, now: Date = new Date()): Promise<MemoryCapture | undefined> =>
{
    if (turn.instanceId === undefined || !turn.events.some((event) => event.kind === "session.finished"))
    {
        return undefined;
    }

    const lines = turnLines(turn.events);

    if (lines.some((line) => line.who === "user" && sameSaid(line.text, WAKE_TEXT)))
    {
        return undefined;
    }

    const text = captureText(lines);

    if (text === undefined)
    {
        return undefined;
    }

    const kind = kindOf(turn.seat, turn.closed);

    if (kind === undefined)
    {
        return undefined;
    }

    const record = await config.store.getSession(config.tenantId, turn.sessionId);
    const audience = audienceOf(turn.seat);
    const source = { type: "turn", sessionId: turn.sessionId, turn: turn.turn, ...(record?.threadId === undefined ? {} : { threadId: record.threadId }) } as const;

    // ⚠ 채널 턴은 말한 사람마다 그 사람의 DM 범위에 정리할 날것을 따로 쌓는다(2026-11-08). 청중은 그 사람 하나이고 텍스트는 그 사람의 메시지와 에이전트의 답뿐이다
    if (audience.kind === "channel")
    {
        for (const userId of speakersOf(turn.events))
        {
            const mine = captureText(linesOf(turn.events, userId));

            if (mine !== undefined)
            {
                await config.store.addCapture(config.tenantId, {
                    id: randomUUID(),
                    kind: "dm_turn",
                    text: mine,
                    source,
                    audience: { kind: "person", userId },
                    instanceId: turn.instanceId,
                    originRef: speakerOriginRef(turn.sessionId, turn.turn, userId),
                    createdAt: now.toISOString(),
                });
            }
        }
    }

    return config.store.addCapture(config.tenantId, {
        id: randomUUID(),
        kind,
        text,
        source,
        audience,
        instanceId: turn.instanceId,
        originRef: turnOriginRef(turn.sessionId, turn.turn),
        createdAt: now.toISOString(),
    });
};

/**
 * 사람이 올린 파일을 날것으로 쌓는다. 팀 · 프로젝트 공간의 텍스트 파일만이고, 메모리 폴더 안의 파일(이미 메모리다)과 삭제한 버전은 쌓지 않는다.
 * 청중은 그 공간의 채널이다. 정리할 때 그 버전을 읽으므로 텍스트는 담지 않는다.
 */
export const captureUpload = async (scope: SpaceScope, version: FileVersion, mediaType: string, config: KernelConfig, now: Date = new Date()): Promise<MemoryCapture | undefined> =>
{
    const channel = channelOfSpace(scope);

    if (channel === undefined || version.author.type !== "user_actor" || version.operation === "deleted" || isMemoryPath(version.path) || !isTextMedia(mediaType))
    {
        return undefined;
    }

    return config.store.addCapture(config.tenantId, {
        id: randomUUID(),
        kind: "file",
        source: { type: "file", space: scope, path: version.path, fileId: version.fileId, version: version.version },
        audience: { kind: "channel", channel },
        originRef: fileOriginRef(version.fileId, version.version),
        createdAt: now.toISOString(),
    });
};
