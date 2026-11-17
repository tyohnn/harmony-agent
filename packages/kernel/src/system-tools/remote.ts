import { createHash, randomUUID } from "node:crypto";

import type { KernelConfig } from "../config";
import { linkSystemTurn, type SystemLink } from "./link";
import { sdkToolName, type SystemTool, type ToolCaller } from "./registry";

/**
 * 시스템 도구의 `os` 서버를 턴마다 DB 에 적고 실행기의 연결에 잇는다(실행 구조 C-2, 2026-11-08 에 키를 제거했다).
 *
 * ⚠ **키가 없다.** 예전에는 턴마다 서명한 키를 실행기의 환경에 두고 클로드 코드가 HTTP 창구를 호출했다. 그 환경은 모델의 셸도 읽어서, 모델이
 *    키로 창구를 직접 호출할 수 있었다(「자동」 방식에서 분류기를 앞지르는 틈, Vercel 보안 리뷰 #21 · #22). 이제 클로드 코드의 MCP 말은 실행기가
 *    서버로 가는 연결로 전달하고(`../runner/link-mcp.ts`), 서버는 그 연결의 차례로 처리한다(`link.ts`). 셸이 읽을 키가 없다.
 * ⚠ **창구는 여전히 클로드 코드가 훅으로 알린 호출만 받는다.** 서버가 `PreToolUse` 훅을 받을 때 그 호출(도구 호출 번호 · 도구 · 입력)을 적어 두고
 *    (`expect`), 클로드 코드가 `_meta["claudecode/toolUseId"]` 로 담아 보낸 번호가 적어 둔 호출이고 입력도 같을 때만 한 번 처리한다. 거절되거나 끝난
 *    호출은 삭제한다(`settle`). 같은 사용자가 실행기 · 클로드 코드의 관에 말을 끼워 넣는 경로가 남아 있어서다.
 * ⚠ **사람에게 묻는 동안에는 처리하지 않는다.** 서버가 그 호출을 묻기로 답하거나 승인 질문을 받으면 붙들고(`hold`), 사람이 허락하면 푼다(`clear`).
 *    훅이 빈 답이어도 「승인 요청」 방식의 쓰기 도구는 SDK 가 물을 것이라 처음부터 붙든다(`real-answers.ts` 의 `holdsUntilAnswered`).
 * ⚠ **턴 · 호출 · 허락은 DB 의 표(`SystemTurnStore`)에 적는다**(2026-11-06). 연결이 턴을 연 인스턴스에 붙어 있으니 어느 인스턴스가 받을지는
 *    더 문제가 아니지만, 판정의 원본을 한 곳에 둔다.
 * ⚠ **DB 에 쓰는 일은 턴마다 한 줄로 세워 차례대로 한다.** 훅의 답 · 승인의 답을 실행기에 보내기 전에 그 쓰기가 끝나야 한다(`real.ts`). 그래야
 *    클로드 코드가 도구를 호출할 때 적어 둔 호출 · 붙든 호출 · 허락이 DB 에 있다. 실패한 쓰기는 호출한 쪽에 그대로 던지고 줄은 다음 쓰기로 넘어간다.
 * ⚠ **묻기로 답할 호출은 처음부터 붙든 채로 적는다**(`expect` 의 `held`).
 * ⚠ 비교할 키(`SystemTool.keyOf`)는 sha256 으로 줄여 적는다. 쓰려는 내용이 DB 에 남지 않는다.
 */
/** 턴을 DB 에서 삭제하지 못했을 때 그 턴이 남는 시간. 지난 턴은 DB 가 읽지 않는다 */
const LIFETIME_MS = 6 * 60 * 60 * 1000;

/** 실행되는 턴. 연결로 잇는 `os` 서버(`link.ts`)가 이것으로 처리기를 호출한다 */
export interface LiveSystemTurn
{
    readonly turnId: string;
    readonly caller: ToolCaller;
    readonly tools: ReadonlyArray<SystemTool>;
    /** 턴을 시작한 이의 설정. 처리기는 이것으로 호출한다 */
    readonly config: KernelConfig;
}

/** 견줄 키를 DB 에 적을 꼴로 줄인다 */
const digest = (key: string): string => createHash("sha256").update(key).digest("hex");

const keyOf = (tool: SystemTool | undefined, input: unknown): string | undefined =>
{
    const key = tool?.keyOf(input);

    return key === undefined ? undefined : digest(key);
};

export interface OpenedSystemTurn
{
    readonly turnId: string;
    /** 이 턴의 `os` 서버를 실행기의 연결에 잇는다. `send` 는 클로드 코드에 보낼 MCP 메시지를 연결에 담는다 */
    readonly link: (send: (message: unknown) => void) => SystemLink;
    /** `PreToolUse` 훅으로 알린 호출을 적는다. `held` 면 붙든 채로 적는다. 이 턴의 도구가 아니면 적지 않는다 */
    readonly expect: (toolUseId: string, toolName: string, input: unknown, held: boolean) => Promise<void>;
    /** 사람에게 묻는 동안 그 호출을 붙든다. 허락하면 `clear` 로 푼다 */
    readonly hold: (toolUseId: string) => Promise<void>;
    readonly clear: (toolUseId: string) => Promise<void>;
    /** 거절되거나 끝난 호출을 삭제한다 */
    readonly settle: (toolUseId: string) => Promise<void>;
    /** 사람이 허락한 호출 하나를 적는다(DM 에서 더 넓은 자리에 쓰기, `widening.ts`). `key` 는 `SystemTool.keyOf` 의 키다 */
    readonly approve: (key: string) => Promise<void>;
    /** 턴을 DB 에서 삭제한다. 그 뒤로 이 턴의 키는 듣지 않는다 */
    readonly release: () => Promise<void>;
}

/** 턴 하나를 DB 에 적고 그 턴의 `os` 서버(주소와 키)를 낸다. 그 조직의 세션이 아니라 적지 못하면 `undefined` 다 */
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

    const live: LiveSystemTurn = { ...turn, turnId };
    let written: Promise<void> = Promise.resolve();
    // ⚠ 쓰기는 앞의 쓰기가 끝난 뒤에 한다. 같은 호출을 적고 붙들고 푸는 턴이 뒤바뀌지 않게 한다. 실패는 호출한 쪽이 받고, 줄은 막히지 않는다
    const write = (what: string, work: () => Promise<void>): Promise<void> =>
    {
        const done = written.then(work);

        written = done.catch((error: unknown) => console.error(`[kernel] os 창구의 DB 에 쓰지 못했어요(${what}, ${turn.caller.sessionId})`, error));

        return done;
    };

    return {
        turnId,
        link: (send) => linkSystemTurn(live, send),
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
 * 창구에 온 호출이 훅으로 알린 호출이면 DB 에서 그 항목을 삭제하고 `true` 다. 클로드 코드가 담은 도구 호출 번호로 찾고, 도구와 입력이 같아야 하며,
 * 사람에게 묻는 중이면 받지 않는다. 입력이 도구의 모양에 맞지 않으면 처리기가 거절하므로 입력은 비교하지 않는다.
 */
export const takeExpected = async (turn: LiveSystemTurn, tool: SystemTool, input: unknown, toolUseId: string | undefined): Promise<boolean> =>
    toolUseId !== undefined && turn.config.store.takeSystemCall(turn.config.tenantId, turn.turnId, toolUseId, keyOf(tool, input));

/** 사람이 그 호출을 허락했으면 그 허락 하나를 삭제하고 `true` 다(DM 에서 더 넓은 자리에 쓰기) */
export const takeApproval = async (turn: LiveSystemTurn, tool: SystemTool, input: unknown): Promise<boolean> =>
{
    const key = keyOf(tool, input);

    return key !== undefined && turn.config.store.takeSystemApproval(turn.config.tenantId, turn.turnId, key);
};
