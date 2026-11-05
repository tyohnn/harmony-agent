import type { McpSdkServerConfigWithInstance } from "@anthropic-ai/claude-agent-sdk";
import { isCoordinator } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { SYSTEM_TOOLS } from "./index";
import { autoAllowed, OS_SERVER, sdkToolName, toolsFor, type SystemTool } from "./registry";
import { osServer } from "./sdk";

/**
 * 실물 차례 하나에 붙일 시스템 도구. `turns.ts` 가 차례마다 부르고 `real.ts` 가 SDK 의 `mcpServers` · `allowedTools` 에 싣는다.
 *
 * ⚠ **배포가 연 세션(인스턴스 세션)에만 붙인다.** 배포 없이 연 세션은 드라이브의 어느 공간도 읽지 못하므로 도구를 보여 주지 않는다.
 * ⚠ **묻지 않는 도구는 읽기만 하는 것뿐이다.** 쓰는 도구(`drive.write`)는 세션의 권한 방식을 따른다. 「자동」이면 클로드 코드의
 *    분류기가, 「승인 요청」이면 사람이 정한다.
 * ⚠ 서버는 차례마다 새로 세운다. 처리기가 그 세션의 자격을 들고, 팀장 · 진행 담당이 바뀌면 다음 차례부터 코디네이터의 도구가 바뀐다.
 */
export interface SystemTurn
{
    readonly servers: Readonly<Record<string, McpSdkServerConfigWithInstance>>;
    readonly allowedTools: ReadonlyArray<string>;
    /** 모델이 보는 도구의 이름 */
    readonly tools: ReadonlyArray<string>;
}

/** 그 배포의 세션에 줄 도구. 코디네이터만 쓰는 도구는 팀장 · 진행 담당에게만 준다 */
const grantedTools = async (instanceId: string, config: KernelConfig, tools: ReadonlyArray<SystemTool>): Promise<ReadonlyArray<SystemTool>> =>
{
    const [teams, projects] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId)]);

    return toolsFor(tools, { coordinator: isCoordinator(teams, projects, { type: "instance", instanceId }) });
};

/** 그 배포의 세션에 붙을 도구의 이름(모델이 보는 이름). 서버는 세우지 않는다. 브리핑이 더 꺼내 볼 도구를 적을 때 쓴다 */
export const systemToolNames = async (instanceId: string, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): Promise<ReadonlyArray<string>> =>
    (await grantedTools(instanceId, config, tools)).map((tool) => sdkToolName(tool.name));

export const systemTurn = async (sessionId: string, instanceId: string | undefined, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): Promise<SystemTurn | undefined> =>
{
    if (instanceId === undefined)
    {
        return undefined;
    }

    const granted = await grantedTools(instanceId, config, tools);

    return granted.length === 0
        ? undefined
        : {
            servers: { [OS_SERVER]: osServer(granted, { sessionId, instanceId }, config) },
            allowedTools: autoAllowed(granted),
            tools: granted.map((tool) => sdkToolName(tool.name)),
        };
};
