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
 * 메모리의 날것을 쌓는다(2026-11-06, `docs/decisions/2026-11-06-메모리는-날것을-쌓고-백그라운드에서-정리한다.md`). 정리는 시계가 호출하는
 * 정리기(`memory-compile.ts`)가 따로 한다.
 *
 * ⚠ **고용한 에이전트가 연 세션의 끝난 턴만 쌓는다.** 멈춘 턴과 실패한 턴, 고용한 에이전트 없이 연 세션(클로드 코드를 그대로 따라 만든 자리)은 쌓지 않는다.
 * ⚠ **청중은 그 세션이 선 자리(`audienceOf(seat)`)다.** 정리기가 쓸 수 있는 자리의 상한이 된다.
 * ⚠ **채널 턴은 말한 사람마다 따로 쌓지 않는다**(2026-11-18). 프로젝트의 사람은 주인 한 명이라 그 사람의 몫은 프로젝트의 날것과 겹친다. 정리기는
 *    프로젝트 대화의 날것을 그 프로젝트의 메모리에만 정리한다(도메인의 `compileTargets`). 사람 없이 연 실행은 쌓지 않는다.
 * ⚠ **코디네이터를 실행하는 말(`WAKE_TEXT`)로 연 턴은 쌓지 않는다**(2026-11-06 실물 시험). 일을 시키는 글과 진행 경과라 정리기가 지식처럼 적었다.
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
    /** 그 세션을 연 고용한 에이전트. 고용한 에이전트 없이 연 세션은 쌓지 않는다 */
    readonly instanceId?: string;
    /** 그 턴의 이벤트 */
    readonly events: ReadonlyArray<SessionEvent>;
    /** 몇 번째 차례인지(0 부터) */
    readonly turn: number;
    /** 그 턴에 스레드가 끝났다 */
    readonly closed: boolean;
}

const kindOf = (seat: SessionSeat, closed: boolean): CaptureKind | undefined =>
{
    const audience = audienceOf(seat);

    switch (audience.kind)
    {
        case "channel":
            return closed ? "thread_closed" : "thread_turn";
        case "person":
        case "org":
        case "nobody":
            // ⚠ 사람 없이 연 실행(2026-11-08)과 채널 밖에서 사람이 연 세션(2026-11-18), 걷은 자리의 세션(2026-11-20)은 쌓지 않는다. 정리기는 프로젝트 메모리에만 쓰므로 쓸 자리가 없다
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
 * 사람이 올린 파일을 날것으로 쌓는다. 프로젝트 공간의 글 파일만이고(팀 공간의 파일은 정리할 자리가 없다, 2026-11-18), 메모리 폴더 안의 파일(이미 메모리다)과
 * 삭제한 버전은 쌓지 않는다. 청중은 그 프로젝트의 채널이다. 정리할 때 그 버전을 읽으므로 글은 담지 않는다.
 */
export const captureUpload = async (scope: SpaceScope, version: FileVersion, mediaType: string, config: KernelConfig, now: Date = new Date()): Promise<MemoryCapture | undefined> =>
{
    const channel = channelOfSpace(scope);

    if (channel?.kind !== "project" || version.author.type !== "user_actor" || version.operation === "deleted" || isMemoryPath(version.path) || !isTextMedia(mediaType))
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
