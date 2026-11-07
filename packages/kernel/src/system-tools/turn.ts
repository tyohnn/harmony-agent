import { isCoordinator } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import type { ToolCalled } from "../replay";
import { SYSTEM_TOOLS } from "./index";
import { autoAllowed, OS_SERVER, sdkToolName, toolsFor, type SystemTool } from "./registry";
import { openSystemTurn, type OpenedSystemTurn } from "./remote";

/**
 * 실물 차례 하나에 붙일 시스템 도구. `turns.ts` 가 차례마다 부르고 `real.ts` 가 SDK 의 `mcpServers` · `allowedTools` 에 싣는다.
 *
 * ⚠ **배포가 연 세션(인스턴스 세션)에만 붙인다.** 배포 없이 연 세션은 드라이브의 어느 공간도 읽지 못하므로 도구를 보여 주지 않는다.
 * ⚠ **묻지 않는 도구는 읽기만 하는 것뿐이다.** 쓰는 도구(`drive.write`)는 세션의 권한 방식을 따른다. 「자동」이면 클로드 코드의
 *    분류기가, 「승인 요청」이면 사람이 정한다.
 * ⚠ **서버는 커널의 HTTP MCP 창구다(실행 구조 C-2, `remote.ts` · `mcp.ts`).** 차례마다 그 차례를 장부에 적고 짧게 사는 열쇠를 머리에 싣는다.
 *    차례 · 호출 · 허락은 장부의 표에 적어 창구가 어느 인스턴스에서 받아도 같게 판정한다. 처리기는 그 세션의 자격을 들고, 팀장 · 프로젝트의
 *    코디네이터가 바뀌면 다음 차례부터 코디네이터의 도구가 바뀐다. 차례가 끝나면 부르는 쪽이 `release` 로 지워 그 열쇠가 더는 듣지 않게 한다.
 * ⚠ 스레드를 끝내는 도구(`thread.done`, 10c-5)는 채널 스레드의 세션에만 준다. 코디네이터의 채널 세션 · 사람이 연 세션에는 서지 않는다.
 * ⚠ 재생 차례에는 서버를 세우지 않는다. `replays` 를 켠 도구만 녹취의 호출로 처리기를 다시 부른다(`replayedTools`).
 */
export interface SystemTurn
{
    readonly servers: Readonly<Record<string, OpenedSystemTurn["server"]>>;
    readonly allowedTools: ReadonlyArray<string>;
    /** 모델이 보는 도구의 이름 */
    readonly tools: ReadonlyArray<string>;
    /** 실행기의 환경에 더할 것(그 차례의 열쇠) */
    readonly env: OpenedSystemTurn["env"];
    /** 훅으로 알린 호출을 적고 지운다. 창구는 적어 둔 호출만 처리한다(`remote.ts`) */
    readonly expect: OpenedSystemTurn["expect"];
    readonly hold: OpenedSystemTurn["hold"];
    readonly clear: OpenedSystemTurn["clear"];
    readonly settle: OpenedSystemTurn["settle"];
    /** 사람이 허락한 호출을 적는다(DM 에서 더 넓은 자리에 쓰기, `widening.ts`) */
    readonly approve: OpenedSystemTurn["approve"];
    /** 차례를 창구의 장부에서 지운다. 차례가 끝나면 부른다 */
    readonly release: OpenedSystemTurn["release"];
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

export const systemTurn = async (sessionId: string, instanceId: string | undefined, config: KernelConfig, tools: ReadonlyArray<SystemTool> = SYSTEM_TOOLS): Promise<SystemTurn | undefined> =>
{
    if (instanceId === undefined)
    {
        return undefined;
    }

    const granted = await grantedTools(instanceId, sessionId, config, tools);

    if (granted.length === 0)
    {
        return undefined;
    }

    const opened = await openSystemTurn({ caller: { sessionId, instanceId }, tools: granted, config });

    if (opened === undefined)
    {
        return undefined;
    }

    return {
        servers: { [OS_SERVER]: opened.server },
        allowedTools: autoAllowed(granted),
        tools: granted.map((tool) => sdkToolName(tool.name)),
        env: opened.env,
        expect: opened.expect,
        hold: opened.hold,
        clear: opened.clear,
        settle: opened.settle,
        approve: opened.approve,
        release: opened.release,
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
