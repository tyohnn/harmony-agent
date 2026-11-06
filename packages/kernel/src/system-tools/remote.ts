import { randomUUID } from "node:crypto";

import type { KernelConfig } from "../config";
import { claimsOf, publicUrl, signedToken } from "../grants";
import { OS_SERVER, sdkToolName, type ApprovedCalls, type SystemTool, type ToolCaller } from "./registry";

/**
 * 시스템 도구의 `os` 서버를 실행기 밖(커널)의 HTTP MCP 창구로 붙인다(실행 구조 C-2).
 *
 * ⚠ **차례마다 장부에 그 차례를 적고, 짧게 사는 열쇠를 MCP 머리에 싣는다.** 실행기(나중에는 샌드박스)는 이 열쇠로 창구
 *    `POST /api/sessions/<세션>/os` 를 부르고, 창구는 열쇠가 가리키는 차례를 찾아 그 차례를 연 배포의 자격 · 허락의 장부로 처리기를 부른다.
 *    처리기 · 장부 · 허락은 서버에만 있다.
 * ⚠ **열쇠는 그 세션의 그 차례에만 듣는다.** 서명한 본문에 세션 · 조직 · 차례를 싣고, 창구의 세션과 다르거나 차례가 끝나 장부에서 지워졌으면
 *    거절한다. 서명의 만료(`LIFETIME_MS`)는 차례를 지우지 못했을 때 열쇠가 듣는 시간을 줄인다.
 * ⚠ **열쇠는 명세가 아니라 실행기의 환경(`OS_TOKEN_ENV`)으로 간다.** 머리에는 `${…}` 자리만 적고 클로드 코드가 환경에서 채운다(2026-11-06
 *    탐침에서 확인). SDK 는 MCP 설정을 CLI 의 인자(`--mcp-config`)로 넘기므로, 열쇠를 머리에 그대로 적으면 같은 컴퓨터의 누구나 프로세스
 *    목록에서 읽는다. 환경은 같은 사용자만 읽는다. 로컬 어댑터의 한계이고 샌드박스(C-6)에서 닫힌다.
 * ⚠ **창구는 클로드 코드가 훅으로 알린 호출만 받는다.** 열쇠는 실행기의 환경에 있어 모델이 셸로 창구를 직접 부를 수 있다. 그러면 권한 방식 ·
 *    늘 묻기 · 더 넓은 쓰기의 물음을 모두 건너뛴다. 그래서 서버가 `PreToolUse` 훅을 받을 때 그 호출(도구 호출 번호 · 도구 · 입력)을 적어 두고
 *    (`expect`), 창구는 클로드 코드가 `_meta["claudecode/toolUseId"]` 로 실어 보낸 번호가 적어 둔 호출이고 입력도 같을 때만 한 번 처리한다.
 *    거절되거나 끝난 호출은 지운다(`settle`).
 * ⚠ **사람에게 묻는 동안에는 처리하지 않는다.** 모델이 백그라운드 셸에서 같은 호출을 미리 내면 사람이 거절해도 쓰기가 남는다. 서버가 그 호출을
 *    묻기로 답하거나 승인 물음을 받으면 붙들고(`hold`), 사람이 허락하면 푼다(`clear`). 남는 틈은 클로드 코드가 훅의 답을 받고 승인 물음을 보내기까지의
 *    순간이다. 그 틈에 끼어들려면 모델이 대화 기록에서 도구 호출 번호를 읽어 그 순간에 내야 하고, 그러면 클로드 코드의 진짜 호출이 거절되어 드러난다.
 * ⚠ 장부는 이 프로세스의 메모리다. 창구와 차례가 같은 서버에서 돌아야 한다(로컬 어댑터). 서버가 다시 뜨면 도는 차례도 함께 사라진다.
 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

/** 그 차례의 `os` 열쇠를 실을 실행기의 환경 이름 */
export const OS_TOKEN_ENV = "OS_PLAYGROUND_TURN_TOKEN";

export interface ExpectedCall
{
    readonly key: string | undefined;
    held: boolean;
}

export interface LiveSystemTurn
{
    readonly turnId: string;
    readonly caller: ToolCaller;
    readonly tools: ReadonlyArray<SystemTool>;
    readonly config: KernelConfig;
    readonly approvals?: ApprovedCalls;
    /** 훅으로 알린 호출. 도구 호출 번호 → 같은 호출인지 견줄 열쇠(`SystemTool.keyOf`)와 사람에게 묻는 중인지 */
    readonly expected: Map<string, ExpectedCall>;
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
    /** 실행기의 환경에 더할 것. 열쇠는 여기에만 있다 */
    readonly env: Readonly<Record<string, string>>;
    /** `PreToolUse` 훅으로 알린 호출을 적는다. 이 차례의 도구가 아니면 적지 않는다 */
    readonly expect: (toolUseId: string, toolName: string, input: unknown) => void;
    /** 사람에게 묻는 동안 그 호출을 붙든다. 허락하면 `clear` 로 푼다 */
    readonly hold: (toolUseId: string) => void;
    readonly clear: (toolUseId: string) => void;
    /** 거절되거나 끝난 호출을 지운다 */
    readonly settle: (toolUseId: string) => void;
    /** 차례를 장부에서 지운다. 그 뒤로 이 차례의 열쇠는 듣지 않는다 */
    readonly release: () => void;
}

/** 차례 하나를 장부에 적고 그 차례의 `os` 서버(주소와 열쇠)를 낸다 */
export const openSystemTurn = (turn: Omit<LiveSystemTurn, "turnId" | "expected">, now: Date = new Date()): OpenedSystemTurn =>
{
    const turnId = randomUUID();
    const token = signedToken({ k: OS_SERVER, s: turn.caller.sessionId, t: turn.config.tenantId, u: turnId, e: now.getTime() + LIFETIME_MS });
    const expected = new Map<string, ExpectedCall>();

    liveTurns().set(turnId, { ...turn, turnId, expected });

    return {
        server: { type: "http", url: systemToolsUrl(turn.caller.sessionId), headers: { authorization: `Bearer \${${OS_TOKEN_ENV}}` }, alwaysLoad: true },
        env: { [OS_TOKEN_ENV]: token },
        expect: (toolUseId, toolName, input) =>
        {
            const tool = turn.tools.find((candidate) => sdkToolName(candidate.name) === toolName);

            if (tool !== undefined)
            {
                expected.set(toolUseId, { key: tool.keyOf(input), held: false });
            }
        },
        hold: (toolUseId) =>
        {
            const call = expected.get(toolUseId);

            if (call !== undefined)
            {
                call.held = true;
            }
        },
        clear: (toolUseId) =>
        {
            const call = expected.get(toolUseId);

            if (call !== undefined)
            {
                call.held = false;
            }
        },
        settle: (toolUseId) =>
        {
            expected.delete(toolUseId);
        },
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

/**
 * 창구에 온 호출이 훅으로 알린 호출이면 그 자리를 지우고 `true` 다. 클로드 코드가 실은 도구 호출 번호로 찾고, 도구와 입력이 같아야 하며,
 * 사람에게 묻는 중이면 받지 않는다. 입력이 도구의 모양에 맞지 않으면 처리기가 거절하므로 입력은 견주지 않는다.
 */
export const takeExpected = (turn: LiveSystemTurn, tool: SystemTool, input: unknown, toolUseId: string | undefined): boolean =>
{
    const call = toolUseId === undefined ? undefined : turn.expected.get(toolUseId);
    const key = tool.keyOf(input);

    if (toolUseId === undefined || call === undefined || call.held || (key !== undefined && call.key !== key))
    {
        return false;
    }

    turn.expected.delete(toolUseId);

    return true;
};
