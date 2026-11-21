import { canControlProject, isManaged, ownsInstance, type AgentInstance, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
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
 * 고용한 에이전트를 보고 움직이는 사람의 관문(2026-11-20). 그 고용한 에이전트를 고용한 사람만이다(도메인의 `ownsInstance`). 남이 고용한 에이전트는 조직 소유자에게도
 * 없는 것이라 부르는 쪽이 `undefined` · `missing` 으로 답한다(창구는 404).
 *
 * ⚠ 지금 실행 · 상태 · 환경 · 도구 권한 · 컴퓨터 다시 띄우기가 이 관문을 지난다. 시스템(일정 · 웹훅 · 앱 이벤트)은 그 고용한 에이전트의 턴 자체라 막지 않는다.
 * ⚠ 하모니의 내부 줄은 어느 사람의 것도 아니다. 하모니를 바꾸는 길은 이 관문보다 먼저 `managed` 로 막는다(`managed.ts`).
 * ⚠ 2026-11-18 의 「다른 사람이 만든 프로젝트의 코디네이터면 보기만」(`controlsDeployment` · `controlsAgent`)을 대신한다. 프로젝트에 더하는 에이전트는 늘 만든
 *    사람이 고용한 것이라(`canJoinProject`) 고용한 사람과 프로젝트를 만든 사람이 같다.
 */
export const ownsDeployment = async (deploymentId: string, config: KernelConfig): Promise<boolean> =>
{
    if (config.principal.kind === "system")
    {
        return true;
    }

    const deployment = await config.store.getAgentInstance(config.tenantId, deploymentId);

    return deployment !== undefined && ownsInstance(config.principal, deployment);
};

/**
 * 사람이 그 고용한 에이전트로 세션을 열 수 있는가(보안 리뷰 2026-11-20). 프로젝트 안이면 먼저 그 프로젝트를 다루는 사람(만든 사람, `canControlProject`)이어야 하고,
 * 그 에이전트가 그 프로젝트에 더한 에이전트이거나 코디네이터여야 한다. 더한 에이전트는 고용한 사람만 열고, 코디네이터인 하모니는 어느 사람의 것도 아니지만
 * 만든 사람이 그 프로젝트 안에서 연다. 프로젝트 밖이면 고용한 사람만 연다.
 *
 * ⚠ 남이 고용한 에이전트로 세션을 열면 그 에이전트 공간의 기억이 내 대화에 실린다. 남의 프로젝트에서 열면 첫 턴이 그 프로젝트를 만든 사람의 앱과 연결로
 *    돈다(뒤 턴은 `controlsSession` 이 막지만 첫 턴은 그 관문을 지나지 않는다). 그래서 `turns.ts` 의 `startInstanceSession` · `openInstanceSession` 이
 *    사람이 부를 때 이 판정을 지난다. 시스템(트리거 · 시계 · 채널 깨우기)은 그 턴 자체라 막지 않는다.
 * ⚠ 채널의 스레드 세션(멘션 · 답글)은 이 판정을 지나지 않는다. 그 자리는 채널의 판정(`canCallAgents`: 프로젝트 채널은 만든 사람만)이 막고,
 *    프로젝트에 더한 에이전트는 모두 만든 사람이 고용한 에이전트다(`canJoinProject`). 팀은 2026-11-20 에 걷었다.
 */
export const opensSessionWith = async (instance: AgentInstance, projectId: string | undefined, config: KernelConfig): Promise<boolean> =>
{
    if (config.principal.kind === "system")
    {
        return true;
    }

    if (projectId === undefined)
    {
        return ownsInstance(config.principal, instance);
    }

    const project = await config.store.getProject(config.tenantId, projectId);

    if (project === undefined || !canControlProject(project, config.principal))
    {
        return false;
    }

    if (project.coordinator.instanceId === instance.id)
    {
        const agent = await config.store.getAgent(config.tenantId, instance.agentId);

        return ownsInstance(config.principal, instance) || (agent !== undefined && isManaged(agent.config));
    }

    return ownsInstance(config.principal, instance) && project.invitees.some((invitee) => invitee.type === "instance" && invitee.instanceId === instance.id);
};

/**
 * 채널의 손잡이(목적 · 계획 · 켜기)를 고칠 수 없을 때의 이유. 프로젝트 채널이면 만든 사람이 아니라서 보기만 하는 것이다(`view-only`).
 * 구성원이 아닌 것(`not-member`)은 팀 채널의 답이었고 팀과 함께 걷었다(2026-11-20). 채널은 프로젝트 채널뿐이라 늘 `view-only` 다.
 */
export const channelRefusal = (scope: ChannelScope): "view-only" | "not-member" => (scope.kind === "project" ? "view-only" : "not-member");
