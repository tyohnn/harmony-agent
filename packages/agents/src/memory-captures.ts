import { ofTenant, type LedgerState } from "./ledger";
import type { MemoryCapture } from "./memory-capture";
import type { CaptureStore } from "./store-captures";

/**
 * 메모리 DB 의 날것(capture). 번호마다 한 줄이고, 키(`originRef`)는 조직 안에서 하나다. Postgres 의 유일 제약 `(tenant_id, origin_ref)` 과 같은 규칙이다.
 *
 * ⚠ 잡기는 한 프로세스 안에서 차례로 실행된다. 자바스크립트는 한 줄씩 실행되므로 기다리는 사이에 끼어들 틈이 없다.
 */
const copy = (capture: MemoryCapture): MemoryCapture => structuredClone(capture);

export const memoryCaptures = (state: LedgerState, save: () => void): CaptureStore => ({
    addCapture: async (tenantId, capture) =>
    {
        const all = Object.values(state.memoryCaptures);

        if (all.some((each) => each.tenantId === tenantId && each.originRef === capture.originRef) || state.memoryCaptures[capture.id] !== undefined)
        {
            return undefined;
        }

        if (capture.instanceId !== undefined && ofTenant(state.agentInstances, tenantId, capture.instanceId) === undefined)
        {
            return undefined;
        }

        const record: MemoryCapture = { ...structuredClone(capture), tenantId, status: "pending", attempts: 0, updatedAt: capture.createdAt };

        state.memoryCaptures[capture.id] = record;
        save();

        return copy(record);
    },
    claimCaptures: async (tenantId, claim) =>
    {
        const ready = Object.values(state.memoryCaptures)
            .filter((each) => each.tenantId === tenantId && (each.status === "pending" || (each.status === "compiling" && (each.claimedAt ?? "") < claim.staleBefore)))
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id))
            .slice(0, Math.max(claim.limit, 0));

        const claimed = ready.map((each): MemoryCapture =>
        {
            const next: MemoryCapture = { ...each, status: "compiling", attempts: each.attempts + 1, claimedAt: claim.now, updatedAt: claim.now };

            state.memoryCaptures[each.id] = next;

            return copy(next);
        });

        if (claimed.length > 0)
        {
            save();
        }

        return claimed;
    },
    settleCapture: async (tenantId, id, settle) =>
    {
        const found = ofTenant(state.memoryCaptures, tenantId, id);

        if (found?.status !== "compiling" || found.claimedAt !== settle.claimedAt)
        {
            return false;
        }

        const { error: _error, text, ...rest } = found;
        // ⚠ 끝난 날것(completed · failed)은 글을 걷는다. 비공개 채널 · DM 의 말을 정리한 뒤까지 들고 있지 않는다
        const kept = settle.status === "pending" && text !== undefined ? { text } : {};

        state.memoryCaptures[id] = { ...rest, ...kept, status: settle.status, updatedAt: settle.now, ...(settle.error === undefined ? {} : { error: settle.error }) };
        save();

        return true;
    },
    listCaptures: async (tenantId, filter = {}) =>
        Object.values(state.memoryCaptures)
            .filter((each) => each.tenantId === tenantId && (filter.status === undefined || each.status === filter.status))
            .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
            .slice(0, filter.limit ?? 50)
            .map(copy),
});
