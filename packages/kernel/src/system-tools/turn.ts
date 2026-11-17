import { isCoordinator } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import type { ToolCalled } from "../replay";
import { SYSTEM_TOOLS } from "./index";
import { autoAllowed, OS_SERVER, sdkToolName, toolsFor, type SystemTool } from "./registry";
import { openSystemTurn, type OpenedSystemTurn } from "./remote";

/**
 * 실물 턴 하나에 붙일 시스템 도구. `turns.ts` 가 턴마다 호출하고 `real.ts` 가 SDK 의 `mcpServers` · `allowedTools` 에 넣는다.
 *
 * ⚠ **배포가 연 세션(인스턴스 세션)에만 붙인다.** 배포 없이 연 세션은 드라이브의 어느 공간도 읽지 못하므로 도구를 보여 주지 않는다.
 * ⚠ **묻지 않는 도구는 읽기만 하는 것뿐이다.** 쓰는 도구(`drive.write`)는 세션의 권한 방식을 따른다. 「자동」이면 클로드 코드의
 *    분류기가, 「승인 요청」이면 사람이 정한다.
 * ⚠ **서버는 커널에서 실행되고 실행기의 연결로 잇는다(실행 구조 C-2, `remote.ts` · `link.ts`).** 명세에는 서버의 이름만 담고 키는 없다.
 *    턴 · 호출 · 허락은 DB 의 표에 적는다. 처리기는 그 세션의 자격을 들고, 팀장 · 프로젝트의 코디네이터가 바뀌면 다음 턴부터 코디네이터의
 *    도구가 바뀐다. 턴이 끝나면 호출하는 쪽이 `release` 로 DB 에서 삭제한다.
 * ⚠ 스레드를 끝내는 도구(`thread.done`, 10c-5)는 채널 스레드 · DM 스레드의 세션에만 준다. 코디네이터의 채널 세션 · DM 세션에는 서지 않는다.
 * ⚠ 스레드를 여는 도구(`thread.open`, 2026-11-11)는 DM 세션과 코디네이터의 채널 세션에만 준다. 스레드 세션 · 팀원의 세션에는 서지 않는다.
 * ⚠ 재생 턴에는 서버를 세우지 않는다. `replays` 를 켠 도구만 녹화의 호출로 처리기를 다시 호출한다(`replayedTools`).
 */
export interface SystemTurn
{
    /** 연결로 잇는 MCP 서버의 이름(`os`). 명세의 `linkedMcp` 로 간다 */
    readonly linked: ReadonlyArray<string>;
    /** 이 턴의 `os` 서버를 실행기의 연결에 잇는다(`link.ts`) */
    readonly link: OpenedSystemTurn["link"];
    readonly allowedTools: ReadonlyArray<string>;
    /** 모델이 보는 도구의 이름 */
    readonly tools: ReadonlyArray<string>;
    /** 훅으로 알린 호출을 적고 삭제한다. 창구는 적어 둔 호출만 처리한다(`remote.ts`) */
    readonly expect: OpenedSystemTurn["expect"];
    readonly hold: OpenedSystemTurn["hold"];
    readonly clear: OpenedSystemTurn["clear"];
    readonly settle: OpenedSystemTurn["settle"];
    /** 사람이 허락한 호출을 적는다(DM 에서 더 넓은 범위에 쓰기, `widening.ts`) */
    readonly approve: OpenedSystemTurn["approve"];
    /** 턴을 창구의 DB 에서 삭제한다. 턴이 끝나면 호출한다 */
    readonly release: OpenedSystemTurn["release"];
}

/** 그 배포의 세션에 줄 도구. 코디네이터만 쓰는 도구는 팀장 · 프로젝트의 코디네이터에게만, 스레드의 도구는 채널 스레드의 세션에만 준다 */
const grantedTools = async (instanceId: string, sessionId: string, config: KernelConfig, tools: ReadonlyArray<SystemTool>): Promise<ReadonlyArray<SystemTool>> =>
{
    const [teams, projects, session] = await Promise.all([config.store.listTeams(config.tenantId), config.store.listProjects(config.tenantId), config.store.getSession(config.tenantId, sessionId)]);

    return toolsFor(tools, {
        coordinator: isCoordinator(teams, projects, { type: "instance", instanceId }),
        thread: session?.threadId !== undefined || session?.header.dmThread !== undefined,
        dm: session?.header.dm === true,
        channelSession: session?.header.channel !== undefined,
        personal: session?.header.dm === true || session?.header.dmThread !== undefined,
    });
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
        linked: [OS_SERVER],
        link: opened.link,
        allowedTools: autoAllowed(granted),
        tools: granted.map((tool) => sdkToolName(tool.name)),
        expect: opened.expect,
        hold: opened.hold,
        clear: opened.clear,
        settle: opened.settle,
        approve: opened.approve,
        release: opened.release,
    };
};

/**
 * 재생에서 처리기를 다시 호출할 도구. 녹화의 호출 하나를 받아 그 이름이 이 배포의 세션에 줄 도구이고 `replays` 를 켠 것이면 녹화의 입력으로
 * 지금의 세션의 자격으로 호출한다. 배포 없이 연 세션이거나 그런 도구가 없으면 `undefined` 다.
 *
 * ⚠ 녹화의 결과는 그대로 낸다. 다시 호출한 처리기의 답은 이벤트로 내지 않고, 실패하면 경고만 남긴다. 녹화에서 모델이 그 답을 읽고 다음 메시지를
 *    선택했기 때문이다.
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
            console.warn(`[kernel] 재생에서 다시 호출한 시스템 도구가 실패했어요(${call.name}, ${sessionId}): ${outcome.message}`);
        }
    };
};
