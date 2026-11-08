import { createHash, randomUUID } from "node:crypto";

import { kernelEnv, kernelFor, type KernelConfig, type KernelEnv } from "../config";
import { claimsOf, publicUrl, signedToken } from "../grants";
import { OS_SERVER, sdkToolName, type SystemTool, type ToolCaller } from "./registry";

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
 *    묻기로 답하거나 승인 물음을 받으면 붙들고(`hold`), 사람이 허락하면 푼다(`clear`). 훅이 빈 답이어도 「승인 요청」 방식의 쓰기 도구는 SDK 가 물을 것이라
 *    처음부터 붙든다(`real-answers.ts` 의 `holdsUntilAnswered`, Vercel 보안 리뷰 #21 · #22). 「자동」 방식은 사람의 허락이 없어 붙들지 않고, 그 틈은 자리마다의
 *    격리(C-6)가 닫는다.
 * ⚠ **차례 · 호출 · 허락은 장부의 표(`SystemTurnStore`)에 적는다**(2026-11-06). 차례를 연 인스턴스와 창구의 요청을 받는 인스턴스가 달라도
 *    판정이 같다. 창구는 장부의 차례에서 그 차례를 시작한 이(`principal`)로 설정을 다시 짓고, 준 도구의 이름으로 도구를 다시 고른다.
 * ⚠ **장부에 쓰는 일은 차례마다 한 줄로 세워 차례대로 한다.** 훅의 답 · 승인의 답을 실행기에 보내기 전에 그 쓰기가 끝나야 한다(`real.ts`). 그래야
 *    클로드 코드가 창구를 부를 때 적어 둔 호출 · 붙든 호출 · 허락이 장부에 있다. 실패한 쓰기는 부른 쪽에 그대로 던지고 줄은 다음 쓰기로 넘어간다. 적지 못한
 *    호출 · 허락은 창구가 찾지 못해 거절하는 쪽으로 닫히고, 붙들기를 적지 못하면 `real.ts` 가 그 승인을 거절로 답한다.
 * ⚠ **묻기로 답할 호출은 처음부터 붙든 채로 적는다**(`expect` 의 `held`). 적고 나서 따로 붙들면 그 사이에 모델이 셸로 같은 호출을 낼 틈이 생긴다.
 * ⚠ 견줄 열쇠(`SystemTool.keyOf`)는 sha256 으로 줄여 적는다. 쓰려는 글이 장부에 남지 않는다.
 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

/** 그 차례의 `os` 열쇠를 실을 실행기의 환경 이름 */
export const OS_TOKEN_ENV = "OS_PLAYGROUND_TURN_TOKEN";

/** 창구가 장부에서 다시 지은 도는 차례 */
export interface LiveSystemTurn
{
    readonly turnId: string;
    readonly caller: ToolCaller;
    readonly tools: ReadonlyArray<SystemTool>;
    /** 차례를 시작한 이의 설정. 처리기는 이것으로 부른다 */
    readonly config: KernelConfig;
}

/** 창구의 주소. 창의 라우트 `apps/shell/src/app/api/sessions/[id]/os/route.ts` 와 같아야 한다 */
export const systemToolsUrl = (sessionId: string, env: NodeJS.ProcessEnv = process.env): string => `${publicUrl(env)}/api/sessions/${encodeURIComponent(sessionId)}/os`;

/** 견줄 열쇠를 장부에 적을 꼴로 줄인다 */
const digest = (key: string): string => createHash("sha256").update(key).digest("hex");

const keyOf = (tool: SystemTool | undefined, input: unknown): string | undefined =>
{
    const key = tool?.keyOf(input);

    return key === undefined ? undefined : digest(key);
};

export interface OpenedSystemTurn
{
    readonly server: { readonly type: "http"; readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly alwaysLoad: true };
    /** 실행기의 환경에 더할 것. 열쇠는 여기에만 있다 */
    readonly env: Readonly<Record<string, string>>;
    /** `PreToolUse` 훅으로 알린 호출을 적는다. `held` 면 붙든 채로 적는다. 이 차례의 도구가 아니면 적지 않는다 */
    readonly expect: (toolUseId: string, toolName: string, input: unknown, held: boolean) => Promise<void>;
    /** 사람에게 묻는 동안 그 호출을 붙든다. 허락하면 `clear` 로 푼다 */
    readonly hold: (toolUseId: string) => Promise<void>;
    readonly clear: (toolUseId: string) => Promise<void>;
    /** 거절되거나 끝난 호출을 지운다 */
    readonly settle: (toolUseId: string) => Promise<void>;
    /** 사람이 허락한 호출 하나를 적는다(DM 에서 더 넓은 자리에 쓰기, `widening.ts`). `key` 는 `SystemTool.keyOf` 의 열쇠다 */
    readonly approve: (key: string) => Promise<void>;
    /** 차례를 장부에서 지운다. 그 뒤로 이 차례의 열쇠는 듣지 않는다 */
    readonly release: () => Promise<void>;
}

/** 차례 하나를 장부에 적고 그 차례의 `os` 서버(주소와 열쇠)를 낸다. 그 조직의 세션이 아니라 적지 못하면 `undefined` 다 */
export const openSystemTurn = async (turn: Omit<LiveSystemTurn, "turnId">, now: Date = new Date()): Promise<OpenedSystemTurn | undefined> =>
{
    const { store, tenantId } = turn.config;
    const turnId = randomUUID();
    const expiresAt = now.getTime() + LIFETIME_MS;
    const opened = await store.openSystemTurn(tenantId, {
        turnId,
        sessionId: turn.caller.sessionId,
        instanceId: turn.caller.instanceId,
        tools: turn.tools.map((tool) => tool.name),
        principal: turn.config.principal,
        expiresAt: new Date(expiresAt).toISOString(),
    });

    if (!opened)
    {
        return undefined;
    }

    const token = signedToken({ k: OS_SERVER, s: turn.caller.sessionId, t: tenantId, u: turnId, e: expiresAt });
    let written: Promise<void> = Promise.resolve();
    // ⚠ 쓰기는 앞의 쓰기가 끝난 뒤에 한다. 같은 호출을 적고 붙들고 푸는 차례가 뒤바뀌지 않게 한다. 실패는 부른 쪽이 받고, 줄은 막히지 않는다
    const write = (what: string, work: () => Promise<void>): Promise<void> =>
    {
        const done = written.then(work);

        written = done.catch((error: unknown) => console.error(`[kernel] os 창구의 장부에 쓰지 못했어요(${what}, ${turn.caller.sessionId})`, error));

        return done;
    };

    return {
        server: { type: "http", url: systemToolsUrl(turn.caller.sessionId), headers: { authorization: `Bearer \${${OS_TOKEN_ENV}}` }, alwaysLoad: true },
        env: { [OS_TOKEN_ENV]: token },
        expect: (toolUseId, toolName, input, held) =>
        {
            const tool = turn.tools.find((candidate) => sdkToolName(candidate.name) === toolName);

            return tool === undefined ? written : write("expect", () => store.expectSystemCall(tenantId, turnId, toolUseId, keyOf(tool, input), held));
        },
        hold: (toolUseId) => write("hold", () => store.holdSystemCall(tenantId, turnId, toolUseId, true)),
        clear: (toolUseId) => write("clear", () => store.holdSystemCall(tenantId, turnId, toolUseId, false)),
        settle: (toolUseId) => write("settle", () => store.settleSystemCall(tenantId, turnId, toolUseId)),
        approve: (key) => write("approve", () => store.approveSystemCall(tenantId, turnId, digest(key))),
        release: () => write("release", () => store.closeSystemTurn(tenantId, turnId)),
    };
};

/**
 * 창구에 들어온 열쇠가 가리키는 도는 차례. 서명이 틀리거나 끝났거나 다른 세션의 열쇠거나 장부에 없는 차례면 `undefined` 다. 장부의 도구 이름 가운데
 * `tools` 에 없는 것은 고르지 않는다.
 */
export const systemTurnOf = async (sessionId: string, authorization: string | null, tools: ReadonlyArray<SystemTool>, env: KernelEnv = kernelEnv(), now: Date = new Date()): Promise<LiveSystemTurn | undefined> =>
{
    const token = /^Bearer\s+(.+)$/i.exec(authorization ?? "")?.[1];
    const claims = token === undefined ? undefined : claimsOf(token, now);

    if (claims === undefined || claims.k !== OS_SERVER || claims.s !== sessionId || typeof claims.u !== "string" || typeof claims.t !== "string")
    {
        return undefined;
    }

    const record = await env.store.getSystemTurn(claims.t, sessionId, claims.u, now);

    if (record === undefined)
    {
        return undefined;
    }

    return {
        turnId: record.turnId,
        caller: { sessionId, instanceId: record.instanceId },
        tools: tools.filter((tool) => record.tools.includes(tool.name)),
        config: kernelFor(claims.t, record.principal, env),
    };
};

/**
 * 창구에 온 호출이 훅으로 알린 호출이면 장부에서 그 자리를 지우고 `true` 다. 클로드 코드가 실은 도구 호출 번호로 찾고, 도구와 입력이 같아야 하며,
 * 사람에게 묻는 중이면 받지 않는다. 입력이 도구의 모양에 맞지 않으면 처리기가 거절하므로 입력은 견주지 않는다.
 */
export const takeExpected = async (turn: LiveSystemTurn, tool: SystemTool, input: unknown, toolUseId: string | undefined): Promise<boolean> =>
    toolUseId !== undefined && turn.config.store.takeSystemCall(turn.config.tenantId, turn.turnId, toolUseId, keyOf(tool, input));

/** 사람이 그 호출을 허락했으면 그 허락 하나를 지우고 `true` 다(DM 에서 더 넓은 자리에 쓰기) */
export const takeApproval = async (turn: LiveSystemTurn, tool: SystemTool, input: unknown): Promise<boolean> =>
{
    const key = keyOf(tool, input);

    return key !== undefined && turn.config.store.takeSystemApproval(turn.config.tenantId, turn.turnId, key);
};
