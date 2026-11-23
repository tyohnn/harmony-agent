import { ofTenant, type LedgerState } from "./ledger";
import { sourceOk } from "./memory-agent-listings";
import { usableEnvironment } from "./memory-environments";
import type { AgentInstance, Store } from "./store";

export type DeploymentLedger = Pick<Store, "updateAgentInstance">;

/**
 * 메모리 DB 의 고용한 에이전트 실행하기(8단계): 상태 · 환경 · 도구 권한 · 게시본의 버전 바꾸기. 고용 · 읽기는 `memory-store.ts` 에 있다.
 * ⚠ 보관한 고용한 에이전트는 바꾸지 않고 `archived` 를 돌려준다. 그 테넌트의 보관하지 않은 환경이 아니면 바꾸지 않고 `undefined` 다.
 */
export const memoryDeployments = (state: LedgerState, save: () => void): DeploymentLedger => ({
    updateAgentInstance: async (tenantId, id, patch, now) =>
    {
        const found = ofTenant(state.agentInstances, tenantId, id);

        if (found === undefined || found.status === "archived")
        {
            return found === undefined ? undefined : "archived";
        }

        if (patch.environmentId !== undefined && !usableEnvironment(state, tenantId, patch.environmentId))
        {
            return undefined;
        }

        // ⚠ 버전을 옮기는 것은 게시본으로 고용한 줄뿐이고 그 게시본에 있는 버전이어야 한다(「업데이트」, 2026-11-23). 마켓 게시본이면 심사를 통과한 버전이다
        const moved = found.listingId !== undefined ? { listingId: found.listingId } : found.marketListingId !== undefined ? { marketListingId: found.marketListingId } : undefined;

        if (patch.agentVersion !== undefined && (moved === undefined || !sourceOk(state, tenantId, { ...moved, agentVersion: patch.agentVersion })))
        {
            return undefined;
        }

        const { pausedReason: _cleared, toolPermissions: _tools, ...rest } = found;
        const reason = patch.pausedReason === undefined ? found.pausedReason : (patch.pausedReason ?? undefined);
        // ⚠ 도구 권한은 통째로 바꾸고, 비면 칸을 뺀다(Postgres 의 `{}` 와 같은 읽기)
        const tools = patch.toolPermissions === undefined ? found.toolPermissions : patch.toolPermissions;
        const next: AgentInstance = {
            ...rest,
            ...(tools === undefined || Object.keys(tools).length === 0 ? {} : { toolPermissions: structuredClone(tools) }),
            ...(reason === undefined ? {} : { pausedReason: reason }),
            ...(patch.status === undefined ? {} : { status: patch.status, statusChangedAt: now }),
            ...(patch.environmentId === undefined ? {} : { environmentId: patch.environmentId }),
            ...(patch.agentVersion === undefined ? {} : { agentVersion: patch.agentVersion }),
        };

        state.agentInstances[id] = next;
        save();

        return structuredClone(next);
    },
});
