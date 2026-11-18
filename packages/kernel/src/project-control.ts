import { canControlProject, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { projectOfSession } from "./runner";

/**
 * 프로젝트를 다루는 사람의 관문(2026-11-18). 규칙은 도메인의 `canControlProject` 하나이고, 여기서는 세션이 선 프로젝트를 찾아 넘긴다.
 *
 * ⚠ **세션의 프로젝트는 실행 주체와 같은 길로 찾는다**(`runner.ts` 의 `projectOfSession`). 프로젝트 채널의 스레드 세션 · 코디네이터의 채널 세션과, 자리 없이
 *    실행된 배포의 세션은 그 배포가 맡은 프로젝트가 하나일 때 그 프로젝트의 것이다. 그 턴을 실행하는 사람과 그 세션을 다루는 사람이 같아야 한다.
 * ⚠ 프로젝트 밖의 세션(DM · 팀 채널 · 사람이 연 세션)은 이 관문이 막지 않는다. 그 세션의 규칙(구성원 · 시작한 사람)이 따로 판정한다.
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
 * 채널의 손잡이(목적 · 계획 · 켜기)를 고칠 수 없을 때의 이유. 프로젝트 채널이면 만든 사람이 아니라서 보기만 하는 것이고(`view-only`), 팀 채널이면
 * 구성원이 아닌 것이다(`not-member`).
 */
export const channelRefusal = (scope: ChannelScope): "view-only" | "not-member" => (scope.kind === "project" ? "view-only" : "not-member");
