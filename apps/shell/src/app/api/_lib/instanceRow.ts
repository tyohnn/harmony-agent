import type { AgentInstance } from "@os-playground/agents";

/**
 * 창구가 내보내는 고용한 에이전트 한 줄. 화면이 읽는 칸(`lib/agentsApi.ts` 의 `AgentInstanceRow`)만 골라 싣는다.
 *
 * ⚠ 줄을 통째로 펼쳐 싣지 않는다. 조직 · 고용한 사람 · 메모리 저장소 · 도구 권한처럼 화면이 읽지 않는 칸이 새로 생겨도 밖으로 나가지 않게 하려는 것이다.
 */
export const instanceRow = (instance: AgentInstance) => ({
    id: instance.id,
    name: instance.name,
    home: instance.home,
    hiredAt: instance.hiredAt,
    status: instance.status,
    ...(instance.agentId === undefined ? {} : { agentId: instance.agentId }),
    ...(instance.listingId === undefined ? {} : { listingId: instance.listingId }),
    ...(instance.marketListingId === undefined ? {} : { marketListingId: instance.marketListingId }),
    ...(instance.agentVersion === undefined ? {} : { agentVersion: instance.agentVersion }),
    ...(instance.initialMessage === undefined ? {} : { initialMessage: instance.initialMessage }),
    ...(instance.budgetUsd === undefined ? {} : { budgetUsd: instance.budgetUsd }),
    ...(instance.pausedReason === undefined ? {} : { pausedReason: instance.pausedReason }),
    ...(instance.statusChangedAt === undefined ? {} : { statusChangedAt: instance.statusChangedAt }),
    ...(instance.environmentId === undefined ? {} : { environmentId: instance.environmentId }),
});
