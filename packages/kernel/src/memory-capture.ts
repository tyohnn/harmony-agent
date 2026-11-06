import { randomUUID } from "node:crypto";

import {
    audienceOf,
    captureText,
    channelOfSpace,
    fileOriginRef,
    isMemoryPath,
    isTextMedia,
    turnOriginRef,
    type CaptureKind,
    type CapturedLine,
    type FileVersion,
    type MemoryCapture,
    type SessionSeat,
    type SpaceScope,
} from "@os-playground/agents";
import type { SessionEvent } from "@os-playground/session";

import type { KernelConfig } from "./config";
import { WAKE_TEXT, sameSaid } from "./wake-text";

/**
 * 메모리의 날것을 쌓는다(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`). 정리는 시계가 부르는
 * 정리기(`memory-compile.ts`)가 따로 한다.
 *
 * ⚠ **배포가 연 세션의 끝난 차례만 쌓는다.** 멈춘 차례와 실패한 차례, 배포 없이 연 세션(클로드 코드를 그대로 따라 만든 자리)은 쌓지 않는다.
 * ⚠ **청중은 그 세션이 선 자리(`audienceOf(seat)`)다.** 정리기가 쓸 수 있는 자리의 상한이 된다.
 * ⚠ **코디네이터를 깨우는 말(`WAKE_TEXT`)로 연 차례는 쌓지 않는다**(2026-11-06 실물 시험). 일을 시키는 글과 진행 경과라 정리기가 지식처럼 적었다.
 * ⚠ 쌓지 못해도 차례는 그대로 간다. 부르는 쪽이 실패를 서버 기록에만 남긴다.
 * ⚠ 녹취 재생에서도 쌓는다. 정리기가 실물 모드에서만 돌므로 토큰을 쓰지 않는다.
 */

/** 그 차례의 말과 답. 사람의 말(`user.said`)과 답의 정본(`assistant.text`, 하위 에이전트의 답은 뺀다)이다 */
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

/** 날것으로 쌓을 차례. 커널의 살아 있는 세션에서 고른다 */
export interface TurnToCapture
{
    readonly sessionId: string;
    readonly seat: SessionSeat;
    /** 그 세션을 연 배포. 배포 없이 연 세션은 쌓지 않는다 */
    readonly instanceId?: string;
    /** 그 차례의 사건 */
    readonly events: ReadonlyArray<SessionEvent>;
    /** 몇 번째 차례인지(0 부터) */
    readonly turn: number;
    /** 그 차례에 스레드가 끝났다 */
    readonly closed: boolean;
}

const kindOf = (seat: SessionSeat, closed: boolean): CaptureKind =>
{
    const audience = audienceOf(seat);

    switch (audience.kind)
    {
        case "channel":
            return closed ? "thread_closed" : "thread_turn";
        case "person":
            return "dm_turn";
        case "org":
            return "run_turn";
    }
};

/** 차례 하나를 날것으로 쌓는다. 쌓았으면 그 날것을, 쌓을 것이 없거나 이미 쌓았으면 `undefined` 를 돌려준다 */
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

    const record = await config.store.getSession(config.tenantId, turn.sessionId);

    return config.store.addCapture(config.tenantId, {
        id: randomUUID(),
        kind: kindOf(turn.seat, turn.closed),
        text,
        source: { type: "turn", sessionId: turn.sessionId, turn: turn.turn, ...(record?.threadId === undefined ? {} : { threadId: record.threadId }) },
        audience: audienceOf(turn.seat),
        instanceId: turn.instanceId,
        originRef: turnOriginRef(turn.sessionId, turn.turn),
        createdAt: now.toISOString(),
    });
};

/**
 * 사람이 올린 파일을 날것으로 쌓는다. 팀 · 프로젝트 공간의 글 파일만이고, 메모리 폴더 안의 파일(이미 메모리다)과 지운 판은 쌓지 않는다.
 * 청중은 그 공간의 채널이다. 정리할 때 그 판을 읽으므로 글은 담지 않는다.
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
