import { setTimeout as sleep } from "node:timers/promises";

import type { Query, SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import type { SessionEvent } from "@os-playground/session";

/** 문맥의 항목별 크기를 담은 이벤트이다. 세션 레일의 컨텍스트가 그린다 */
export type ContextUsageEvent = Extract<SessionEvent, { kind: "context.usage" }>;

/**
 * 턴이 끝날 때 SDK 에 묻는 문맥의 항목별 크기(`query.getContextUsage()`, 클로드 코드의 `/context`)를 이벤트로 옮긴다.
 *
 * ⚠ **컨텍스트 윈도우의 크기는 `rawMaxTokens` 에서 읽는다.** 클로드 코드의 `/context` 가 「전체 / 창 tokens (n%)」의 분모로 그리는 값이
 *    `rawMaxTokens` 다(CLI 2.1.318 의 화면 코드). 이 버전의 CLI 는 두 칸에 같은 값(모델의 윈도우, 압축 윈도우를 따로 정했으면 그 윈도우)를
 *    넣지만 두 칸이 갈라지면 `/context` 를 따라야 실물 앱과 같은 수가 보인다. 2026-11-05 에 claude-haiku-5-5 로 받은 응답은
 *    두 칸이 모두 1,000,000 이었다.
 * ⚠ 항목의 색은 CSS 색이 아니라 클로드 코드 테마의 키다(`promptBorder` · `inactive` · `warning` · `purple_FOR_SUBAGENTS_ONLY`).
 *    셸이 그 키를 제 색으로 바꿔 그린다.
 * ⚠ 응답에는 터미널의 칸 그림(`gridRows`)과 하위 목록이 더 담겨 온다. 이벤트에는 화면이 쓰는 칸만 옮기고, 응답 전체는 녹화의
 *    `raw` 에 남긴다.
 */
export const contextUsageEvent = (response: SDKControlGetContextUsageResponse): ContextUsageEvent => ({
    kind: "context.usage",
    totalTokens: response.totalTokens,
    maxTokens: response.rawMaxTokens,
    percentage: response.percentage,
    categories: response.categories.map((category) => ({
        ...(category.id === undefined ? {} : { id: category.id }),
        name: category.name,
        tokens: category.tokens,
        color: category.color,
        kind: category.kind,
    })),
    mcpTools: response.mcpTools.map((tool) => ({ name: tool.name, serverName: tool.serverName, tokens: tool.tokens })),
    memoryFiles: response.memoryFiles.map((file) => ({ path: file.path, type: file.type, tokens: file.tokens })),
    agents: response.agents.map((agent) => ({ agentType: agent.agentType, source: agent.source, tokens: agent.tokens })),
});

/**
 * 문맥을 측정하는 데 기다리는 시간(밀리초)이다. Stop 훅 안에서 기다리므로 그동안 턴이 끝나지 않는다. 짧은 대화에서는 0.4초쯤
 * 걸렸다(2026-11-05). SDK 가 항목마다 토큰 세기 API 를 호출하므로 긴 대화에서는 더 걸린다.
 */
export const MEASURE_TIMEOUT_MS = 5000;

/**
 * SDK 에 문맥을 묻는다. 답하지 못하거나 정한 시간 안에 답하지 않으면 `undefined` 를 돌려주고, 호출하는 쪽은 이벤트 없이 넘어간다.
 * 문맥의 크기는 사이드 패널의 정보라서 이것 때문에 턴을 실패로 만들지 않는다.
 */
export const measureContext = async (session: Pick<Query, "getContextUsage">, timeoutMs: number = MEASURE_TIMEOUT_MS): Promise<SDKControlGetContextUsageResponse | undefined> =>
{
    const timer = new AbortController();

    try
    {
        return await Promise.race([
            session.getContextUsage(),
            sleep(timeoutMs, undefined, { signal: timer.signal }),
        ]);
    }
    catch
    {
        return undefined;
    }
    finally
    {
        timer.abort();
    }
};
