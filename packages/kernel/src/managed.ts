import { isManaged } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 그 줄이 하모니의 내부 줄(agent_instance)인가. 운영이 관리하는 에이전트 정의(하모니)를 가리키는 줄이다. 조직이 배포된 에이전트를 바꾸는 연산(상태 · 환경 · 도구 권한 · 팀과 프로젝트에 넣기)과
 * 창구(지금 실행 · 컴퓨터 다시 띄우기)가 먼저 묻고, 그렇다면 `managed` 로 거절한다(2026-11-08 · 2026-11-19, `harmony.ts`).
 *
 * ⚠ 커널의 다른 모듈을 호출하지 않는다. 상태 · 환경 · 팀 · 프로젝트가 모두 이 파일을 호출해서, 여기서 호출하면 고리가 선다.
 */
export const isManagedDeployment = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const deployment = await config.store.getAgentInstance(config.tenantId, id);
    const agent = deployment === undefined ? undefined : await config.store.getAgent(config.tenantId, deployment.agentId);

    return agent !== undefined && isManaged(agent.config);
};
