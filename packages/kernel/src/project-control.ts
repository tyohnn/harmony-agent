import { canControlProject, coordinatesOthersProject, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { isManagedDeployment } from "./managed";
import { projectOfSession } from "./runner";

/**
 * 프로젝트를 다루는 사람의 관문(2026-11-18). 규칙은 도메인의 `canControlProject` 하나이고, 여기서는 세션이 선 프로젝트를 찾아 넘긴다.
 *
 * ⚠ **세션의 프로젝트는 실행 주체와 같은 길로 찾는다**(`runner.ts` 의 `projectOfSession`). 프로젝트 채널의 스레드 세션 · 코디네이터의 채널 세션과, 자리 없이
 *    실행된 고용한 에이전트의 세션은 그 고용한 에이전트가 맡은 프로젝트가 하나일 때 그 프로젝트의 것이다. 그 턴을 실행하는 사람과 그 세션을 다루는 사람이 같아야 한다.
 * ⚠ 프로젝트 밖의 세션(DM · 사람이 연 세션)은 이 관문이 막지 않는다. 그 세션의 규칙(구성원 · 시작한 사람)이 따로 판정한다.
 * ⚠ 말 보내기(`turns.ts` 의 `sendMessage`) · 승인과 질문의 답(`registry.ts` · `durable.ts` 의 `answer`) · 멈추기와 대기열과 백그라운드 작업 멈추기
 *    (`turn-controls.ts`) · 이름 바꾸기와 보관과 삭제(`catalog.ts`)가 이 관문을 지난다. 채널 본문 · 스레드 답글 · 댓글은 도메인의 `canCallAgents` 가,
 *    목적 · 계획 · 코디네이터 · 켜기와 프로젝트 공간에 쓰기는 도메인의 `canWrite`(`canEditPurpose`)가 같은 규칙으로 막는다.
 */
export const controlsSession = async (sessionId: string, config: KernelConfig): Promise<boolean> =>
{
    if (config.principal.kind === "system")
    {
        return true;
    }

    const record = await config.store.getSession(config.tenantId, sessionId);
    const project = record === undefined ? undefined : await projectOfSession(record, config);

    return project === undefined || canControlProject(project, config.principal);
};

/**
 * 고용한 에이전트를 움직이는 사람의 관문(보안 리뷰 2026-11-18). 그 고용한 에이전트가 다른 사람이 만든 프로젝트의 코디네이터면 `false` 다.
 *
 * ⚠ 프로젝트를 맡은 고용한 에이전트의 턴(일정 · 웹훅 · 앱 이벤트 · 지금 실행)은 그 프로젝트를 만든 사람의 연결로 돈다(`runner.ts` 의 `projectOfDeployment`). 그래서
 *    그 고용한 에이전트의 웹훅 비밀 · 지금 실행 · 상태 · 웹훅 대상 · 환경 · 앱 이벤트 구독 · 컴퓨터 다시 띄우기도 만든 사람만 한다. 다른 조직원은 보기만 한다(`view-only`).
 * ⚠ 맡은 프로젝트가 없는 에이전트는 이 관문이 막지 않는다. 그 고용한 에이전트의 턴은 누른 사람의 것이거나 아무도 아니다.
 * ⚠ 하모니는 모든 프로젝트의 코디네이터라 만든 사람으로 세면 하모니가 가리키는 환경을 아무도 고치지 못한다. 그래서 하모니는 조직 소유자가 움직인다
 *    (2026-11-19, 보안 리뷰). 다른 조직원이 그 환경의 금고 줄 · 네트워크를 바꿔 남의 프로젝트에서 도는 하모니의 턴에 싣지 못하게 한다. 하모니 자신을 바꾸는
 *    길은 `managed` 가 따로 막는다.
 */
export const controlsDeployment = async (deploymentId: string, config: KernelConfig): Promise<boolean> => controlsDeployments([deploymentId], config);

/** 고용한 에이전트들을 모두 움직일 수 있는가. 하나라도 다른 사람이 만든 프로젝트의 코디네이터면 `false` 다(`controlsDeployment`) */
export const controlsDeployments = async (deploymentIds: ReadonlyArray<string>, config: KernelConfig): Promise<boolean> =>
{
    if (config.principal.kind === "system")
    {
        return true;
    }

    const projects = await config.store.listProjects(config.tenantId);
    const caller = config.principal.userId;

    const owner = config.principal.role === "owner";
    const verdicts = await Promise.all(deploymentIds.map(async (deploymentId) => !coordinatesOthersProject(projects, deploymentId, caller) || (owner && await isManagedDeployment(deploymentId, config))));

    return verdicts.every(Boolean);
};

/**
 * 에이전트(정의)를 고치고 보관하는 사람의 관문(보안 리뷰 2026-11-18). 그 정의를 쓰는 고용한 에이전트 가운데 하나라도 다른 사람이 만든 프로젝트의 코디네이터면 `false` 다.
 *
 * ⚠ 버전을 고정하지 않은 고용한 에이전트는 다음 세션부터 정의의 최신 버전을 쓴다(`turns.ts` 의 `instanceOptions`). 그래서 남이 시스템 프롬프트 · MCP · 도구를 바꾸면
 *    그 지시가 프로젝트를 만든 사람의 연결로 돌고, 보관하면 그 프로젝트의 고용한 에이전트가 새 세션을 열지 못한다. 버전을 고정한 고용한 에이전트도 보관에는 멈추므로 함께 센다.
 */
export const controlsAgent = async (agentId: string, config: KernelConfig): Promise<boolean> =>
    config.principal.kind === "system" || controlsDeployments((await config.store.listAgentInstances(config.tenantId, agentId)).map((deployment) => deployment.id), config);

/**
 * 채널의 손잡이(목적 · 계획 · 켜기)를 고칠 수 없을 때의 이유. 프로젝트 채널이면 만든 사람이 아니라서 보기만 하는 것이다(`view-only`).
 * 구성원이 아닌 것(`not-member`)은 팀 채널의 답이었고 팀과 함께 걷었다(2026-11-20). 채널은 프로젝트 채널뿐이라 늘 `view-only` 다.
 */
export const channelRefusal = (scope: ChannelScope): "view-only" | "not-member" => (scope.kind === "project" ? "view-only" : "not-member");
