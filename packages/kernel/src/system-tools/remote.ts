import { randomUUID } from "node:crypto";

import type { KernelConfig } from "../config";
import { claimsOf, publicUrl, signedToken } from "../grants";
import { OS_SERVER, type ApprovedCalls, type SystemTool, type ToolCaller } from "./registry";

/**
 * 시스템 도구의 `os` 서버를 실행기 밖(커널)의 HTTP MCP 창구로 붙인다(실행 구조 C-2).
 *
 * ⚠ **차례마다 장부에 그 차례를 적고, 짧게 사는 열쇠를 MCP 머리에 싣는다.** 실행기(나중에는 샌드박스)는 이 열쇠로 창구
 *    `POST /api/sessions/<세션>/os` 를 부르고, 창구는 열쇠가 가리키는 차례를 찾아 그 차례를 연 배포의 자격 · 허락의 장부로 처리기를 부른다.
 *    처리기 · 장부 · 허락은 서버에만 있다.
 * ⚠ **열쇠는 그 세션의 그 차례에만 듣는다.** 서명한 본문에 세션 · 조직 · 차례를 싣고, 창구의 세션과 다르거나 차례가 끝나 장부에서 지워졌으면
 *    거절한다. 서명의 만료(`LIFETIME_MS`)는 차례를 지우지 못했을 때의 울타리다.
 * ⚠ 장부는 이 프로세스의 메모리다. 창구와 차례가 같은 서버에서 돌아야 한다(로컬 어댑터). 서버가 다시 뜨면 도는 차례도 함께 사라진다.
 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

export interface LiveSystemTurn
{
    readonly turnId: string;
    readonly caller: ToolCaller;
    readonly tools: ReadonlyArray<SystemTool>;
    readonly config: KernelConfig;
    readonly approvals?: ApprovedCalls;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSystemTurns?: Map<string, LiveSystemTurn> };

const liveTurns = (): Map<string, LiveSystemTurn> =>
{
    holder.osPlaygroundSystemTurns ??= new Map();

    return holder.osPlaygroundSystemTurns;
};

/** 창구의 주소. 창의 라우트 `apps/shell/src/app/api/sessions/[id]/os/route.ts` 와 같아야 한다 */
export const systemToolsUrl = (sessionId: string, env: NodeJS.ProcessEnv = process.env): string => `${publicUrl(env)}/api/sessions/${encodeURIComponent(sessionId)}/os`;

export interface OpenedSystemTurn
{
    readonly server: { readonly type: "http"; readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly alwaysLoad: true };
    /** 차례를 장부에서 지운다. 그 뒤로 이 차례의 열쇠는 듣지 않는다 */
    readonly release: () => void;
}

/** 차례 하나를 장부에 적고 그 차례의 `os` 서버(주소와 열쇠)를 낸다 */
export const openSystemTurn = (turn: Omit<LiveSystemTurn, "turnId">, now: Date = new Date()): OpenedSystemTurn =>
{
    const turnId = randomUUID();
    const token = signedToken({ k: OS_SERVER, s: turn.caller.sessionId, t: turn.config.tenantId, u: turnId, e: now.getTime() + LIFETIME_MS });

    liveTurns().set(turnId, { ...turn, turnId });

    return {
        server: { type: "http", url: systemToolsUrl(turn.caller.sessionId), headers: { authorization: `Bearer ${token}` }, alwaysLoad: true },
        release: () =>
        {
            liveTurns().delete(turnId);
        },
    };
};

/** 번호로 도는 차례를 찾는다. 끝난 차례면 `undefined` 다 */
export const liveSystemTurn = (turnId: string): LiveSystemTurn | undefined => liveTurns().get(turnId);

/** 창구에 들어온 열쇠가 가리키는 도는 차례. 서명이 틀리거나 끝났거나 다른 세션의 열쇠거나 끝난 차례면 `undefined` 다 */
export const systemTurnOf = (sessionId: string, authorization: string | null, now: Date = new Date()): LiveSystemTurn | undefined =>
{
    const token = /^Bearer\s+(.+)$/i.exec(authorization ?? "")?.[1];
    const claims = token === undefined ? undefined : claimsOf(token, now);

    if (claims === undefined || claims.k !== OS_SERVER || claims.s !== sessionId || typeof claims.u !== "string")
    {
        return undefined;
    }

    const turn = liveTurns().get(claims.u);

    return turn !== undefined && turn.caller.sessionId === sessionId && turn.config.tenantId === claims.t ? turn : undefined;
};
