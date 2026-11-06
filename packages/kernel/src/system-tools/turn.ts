import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { isCoordinator } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import type { ToolCalled } from "../replay";
import { SYSTEM_TOOLS } from "./index";
import { autoAllowed, OS_SERVER, sdkToolName, toolsFor, type ApprovedCalls, type SystemTool } from "./registry";
import { osServer } from "./sdk";

/**
 * 실물 차례 하나에 붙일 시스템 도구. `turns.ts` 가 차례마다 부르고 `real.ts` 가 SDK 의 `mcpServers` · `allowedTools` 에 싣는다.
 *
 * ⚠ **배포가 연 세션(인스턴스 세션)에만 붙인다.** 배포 없이 연 세션은 드라이브의 어느 공간도 읽지 못하므로 도구를 보여 주지 않는다.
 * ⚠ **묻지 않는 도구는 읽기만 하는 것뿐이다.** 쓰는 도구(`drive.write`)는 세션의 권한 방식을 따른다. 「자동」이면 클로드 코드의
 *    분류기가, 「승인 요청」이면 사람이 정한다.
 * ⚠ 서버는 차례마다 새로 세운다. 처리기가 그 세션의 자격을 들고, 팀장 · 프로젝트의 코디네이터가 바뀌면 다음 차례부터 코디네이터의 도구가 바뀐다.
 * ⚠ 스레드를 끝내는 도구(`thread.done`, 10c-5)는 채널 스레드의 세션에만 준다. 코디네이터의 채널 세션 · 사람이 연 세션에는 서지 않는다.
 * ⚠ 재생 차례에는 서버를 세우지 않는다. `replays` 를 켠 도구만 녹취의 호출로 처리기를 다시 부른다(`replayedTools`).
 */
export interface SystemTurn
{
    readonly servers: Readonly<Record<string, McpSdkServerConfigWithInstance>>;
    readonly allowedTools: ReadonlyArray<string>;
    /** 모델이 보는 도구의 이름 */
    readonly tools: ReadonlyArray<string>;
}

/** 그 배포의 세션에 줄 도구. 코디네이터만 쓰는 도구는 팀장 · 프로젝트의 코디네이터에게만, 스레드의 도구는 채널 스레드의 세션에만 준다 */
const grantedTools = async (instanceId: string, sessionId: string, config: KernelConfig, tools: ReadonlyArray<SystemTool>): Promise<ReadonlyArray<SystemTool>> =>
{
    const [teams, projects, session] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId), config.store.getSession(config.tenantId, sessionId)]);

    return toolsFor(tools, { coordinator: isCoordinator(teams, projects, { type: "instance", instanceId }), thread: session?.threadId !== undefined });
};

/** 그 세션에 붙을 도구의 이름(모델이 보는 이름). 서버는 세우지 않는다. 브리핑이 더 꺼내 볼 도구를 적을 때 쓴다 */
export const systemToolNames = async (sessionId: string, instanceId: string, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): Promise<ReadonlyArray<string>> =>
    (await grantedTools(instanceId, sessionId, config, tools)).map((tool) => sdkToolName(tool.name));

export const systemTurn = async (sessionId: string, instanceId: string | undefined, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS, approvals?: ApprovedCalls): Promise<SystemTurn | undefined> =>
{
    if (instanceId === undefined)
    {
        return undefined;
    }

    const granted = await grantedTools(instanceId, sessionId, config, tools);

    return granted.length === 0
        ? undefined
        : {
            servers: { [OS_SERVER]: osServer(granted, { sessionId, instanceId }, config, approvals) },
            allowedTools: autoAllowed(granted),
            tools: granted.map((tool) => sdkToolName(tool.name)),
        };
};

/**
 * 재생에서 처리기를 다시 부를 도구. 녹취의 호출 하나를 받아 그 이름이 이 배포의 세션에 줄 도구이고 `replays` 를 켠 것이면 녹취의 입력으로
 * 지금의 세션의 자격으로 부른다. 배포 없이 연 세션이거나 그런 도구가 없으면 `undefined` 다.
 *
 * ⚠ 녹취의 결과는 그대로 낸다. 다시 부른 처리기의 답은 사건으로 내지 않고, 실패하면 경고만 남긴다. 녹취에서 모델이 그 답을 읽고 다음 말을
 *    골랐기 때문이다.
 */
export const replayedTools = async (sessionId: string, instanceId: string | undefined, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): Promise<((call: ToolCalled) => Promise<void>) | undefined> =>
{
    const replaying = instanceId === undefined ? [] : (await grantedTools(instanceId, sessionId, config, tools)).filter((tool) => tool.replays);

    if (instanceId === undefined || replaying.length === 0)
    {
        return undefined;
    }

    return async (call) =>
    {
        const tool = replaying.find((candidate) => sdkToolName(candidate.name) === call.name);
        const outcome = tool === undefined ? undefined : await tool.call(call.input, { sessionId, instanceId }, config);

        if (outcome !== undefined && !outcome.ok)
        {
            console.warn(`[kernel] 재생에서 다시 부른 시스템 도구가 실패했어요(${call.name}, ${sessionId}): ${outcome.message}`);
        }
    };
};
