import type { Audience } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { SYSTEM_TOOLS } from "./system-tools/index";
import { sdkToolName, type SystemTool, type ToolCaller, type WideningAsk } from "./system-tools/registry";

/**
 * DM 에서 더 넓은 곳에 쓰기는 사람에게 묻는다(12b 의 쓰기 쪽, 사람의 결정 2026-11-06). 실물 턴 하나에 서는 허락의 DB 다.
 *
 * 1. PreToolUse 훅(`real.ts`)이 `check` 로 그 호출이 DM 을 연 사람에게 물을 쓰기인지 판정한다. 물을 쓰기면 훅이 「묻기」로 돌려보내 권한 방식이
 *    「자동」이어도 `canUseTool` 이 호출된다. 정의의 「항상 묻기」와 같은 경로다.
 * 2. `canUseTool` 이 `asked` 로 그 질문을 꺼내 승인 카드에 위치(`widening`)를 담는다. 사람이 허락하면 `allow` 로 적고, 거절하면 지금의 해요체
 *    거절 문구(`refusal`)로 답한다.
 * 3. 허락은 `os` 창구의 DB 에 적는다(`approve`, `system-tools/remote.ts`). 창구가 그 호출을 받으면 DB 에서 허락을 꺼내(`takeApproval`)
 *    `ToolCaller.approved` 로 담고, 처리기는 그것이 있을 때만 그 위치에 쓴다. 창구가 다른 인스턴스에서 받아도 같다. 메모리도 메모리 도구(`memory.*`)라서
 *    같은 경로를 지난다(2026-11-06).
 *
 * ⚠ **허락이 없으면 쓰지 않는 쪽으로 닫힌다.** 훅의 「묻기」가 SDK 의 다른 규칙에 밀려 `canUseTool` 이 호출되지 않아도 처리기는 허락을 찾지
 *    못해 지금처럼 거절한다. 그래서 「항상 허용」의 규칙을 적지 않고(`canAlwaysAllow` 없음) 허락 하나는 호출 하나에만 쓰인다.
 * ⚠ **허락은 도구 이름과 확인한 입력으로 맞춘다.** 처리기는 도구 호출의 번호를 받지 못하므로, 모델이 넘긴 입력과 SDK 의 zod 를 지난 입력을
 *    같은 Effect Schema 로 확인해 칸 이름 차례로 적은 키(`keyOf`)로 비교한다. 같은 입력이면 사람이 허락한 그 쓰기와 같다.
 * ⚠ **처리기는 허락이 있어도 다시 판정한다.** 허락한 뒤 채널에서 빠졌으면 그 곳은 더 이상 묻는 곳이 아니라서 쓰지 않는다.
 * ⚠ 홈에 메모리를 펼치지 않으므로 파일 도구를 판정하는 기억의 문은 없앴다(2026-11-06). 메모리를 쓰는 경로는 메모리 도구뿐이다.
 */
export interface WideningGate
{
    readonly check: (toolUseId: string, toolName: string, input: unknown) => Promise<WideningAsk | undefined>;
    readonly asked: (toolUseId: string) => WideningAsk | undefined;
    /** 사람이 허락한 질문을 창구의 DB 에 적는다. 적기가 끝난 뒤에 승인의 답을 보낸다 */
    readonly allow: (toolUseId: string) => Promise<void>;
}

/**
 * 턴 하나의 허락 DB. `caller` 는 그 세션과 배포, `audience` 는 그 세션의 청중이고, `approve` 는 그 턴의 `os` 창구 DB 에 허락을 적는다
 * (`SystemTurn.approve`). 묻는 중인 질문(`asks`)은 훅과 `canUseTool` 이 함께 실행되는 턴 안에만 있으면 되어 메모리에 둔다.
 */
export const wideningGate = (caller: ToolCaller, audience: Audience, config: KernelConfig, approve: (key: string) => Promise<void>, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): WideningGate =>
{
    const asks = new Map<string, WideningAsk & { readonly key: string }>();
    const toolOf = (name: string): SystemTool | undefined => tools.find((each) => sdkToolName(each.name) === name);

    return {
        check: async (toolUseId, toolName, input) =>
        {
            // ⚠ 청중이 DM 이 아니면 물을 일이 없다. 비공개 채널의 턴은 지금처럼 처리기가 거절한다
            if (audience.kind !== "person")
            {
                return undefined;
            }

            const tool = toolOf(toolName);
            const ask = tool === undefined ? undefined : await tool.widens(input, caller, config);
            const key = tool?.keyOf(input);

            if (ask === undefined || key === undefined)
            {
                return undefined;
            }

            asks.set(toolUseId, { ...ask, key });

            return ask;
        },
        asked: (toolUseId) => asks.get(toolUseId),
        allow: async (toolUseId) =>
        {
            const ask = asks.get(toolUseId);

            asks.delete(toolUseId);

            if (ask !== undefined)
            {
                await approve(ask.key);
            }
        },
    };
};
