import { ofTenant, type LedgerState } from "./ledger";
import type { SessionWake } from "./session-wake";
import type { AgendaStore } from "./store-agenda";

/**
 * 메모리 DB 의 세션 예약(2026-11-06). Postgres 의 `session_wake` 와 같은 규칙이다(`store-agenda.ts`). 채널의 계획은 2026-11-23 에 걷었다.
 */
export const memoryAgenda = (state: LedgerState, save: () => void): AgendaStore =>
{
    const sessionHere = (tenantId: string, sessionId: string): boolean => state.sessions[sessionId]?.tenantId === tenantId;
    const keep = (wake: SessionWake): SessionWake =>
    {
        state.sessionWakes = { ...state.sessionWakes, [wake.id]: wake };
        save();

        return structuredClone(wake);
    };
    const pendingOf = (tenantId: string, id: string): SessionWake | undefined =>
    {
        const found = ofTenant(state.sessionWakes, tenantId, id);

        return found?.status === "pending" ? found : undefined;
    };

    return {
        scheduleSessionWake: async (tenantId, wake) =>
            (!sessionHere(tenantId, wake.sessionId) || state.agentInstances[wake.instanceId]?.tenantId !== tenantId || state.sessionWakes[wake.id] !== undefined
                ? undefined
                : keep(structuredClone({ ...wake, tenantId, status: "pending", fired: 0 }))),
        listSessionWakes: async (tenantId, filter = {}) =>
            Object.values(state.sessionWakes)
                .filter((wake) => wake.tenantId === tenantId && (filter.sessionId === undefined || wake.sessionId === filter.sessionId) && (filter.status === undefined || wake.status === filter.status))
                .sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id))
                .map((wake) => structuredClone(wake)),
        dueSessionWakes: async (tenantId, now) =>
            Object.values(state.sessionWakes)
                .filter((wake) => wake.tenantId === tenantId && wake.status === "pending" && Date.parse(wake.at) <= Date.parse(now))
                .sort((left, right) => left.at.localeCompare(right.at) || left.id.localeCompare(right.id))
                .map((wake) => structuredClone(wake)),
        advanceSessionWake: async (tenantId, id, step) =>
        {
            const found = pendingOf(tenantId, id);

            if (found === undefined || Date.parse(found.at) !== Date.parse(step.from))
            {
                return undefined;
            }

            return step.next === undefined
                ? keep({ ...found, status: step.status, fired: found.fired + (step.status === "fired" ? 1 : 0), settledAt: step.now })
                : keep({ ...found, at: step.next, fired: found.fired + 1 });
        },
        cancelSessionWake: async (tenantId, sessionId, id, now) =>
        {
            const found = pendingOf(tenantId, id);

            return found === undefined || found.sessionId !== sessionId ? undefined : keep({ ...found, status: "cancelled", settledAt: now });
        },
    };
};
