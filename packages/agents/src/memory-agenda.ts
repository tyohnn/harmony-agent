import { sameChannel, type ChannelScope } from "./channel";
import { inTenant, ofTenant, type LedgerState } from "./ledger";
import { orderedPlan, patched, type PlanItem } from "./plan";
import type { SessionWake } from "./session-wake";
import type { AgendaStore } from "./store-agenda";

/**
 * 메모리 DB 의 계획과 세션 예약(2026-11-06). Postgres 의 `plan_item` · `session_wake` 와 같은 규칙이다(`store-agenda.ts`).
 */
export const memoryAgenda = (state: LedgerState, save: () => void): AgendaStore =>
{
    const channelHere = (tenantId: string, channel: ChannelScope): boolean =>
        channel.kind === "team" ? ofTenant(state.teams, tenantId, channel.teamId) !== undefined : ofTenant(state.projects, tenantId, channel.projectId) !== undefined;
    const ownerHere = (tenantId: string, ownerId: string | null | undefined): boolean =>
        ownerId === undefined || ownerId === null || ofTenant(state.agentInstances, tenantId, ownerId) !== undefined;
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
        addPlanItem: async (tenantId, item) =>
        {
            if (!channelHere(tenantId, item.channel) || !inTenant(state, tenantId, item.updatedBy) || !ownerHere(tenantId, item.ownerId) || state.planItems[item.id] !== undefined)
            {
                return undefined;
            }

            const record: PlanItem = structuredClone({ ...item, tenantId, updatedAt: item.createdAt });

            state.planItems = { ...state.planItems, [item.id]: record };
            save();

            return structuredClone(record);
        },
        updatePlanItem: async (tenantId, id, patch) =>
        {
            const found = ofTenant(state.planItems, tenantId, id);

            if (found === undefined || !inTenant(state, tenantId, patch.updatedBy) || !ownerHere(tenantId, patch.ownerId))
            {
                return undefined;
            }

            const record = patched(found, structuredClone(patch));

            state.planItems = { ...state.planItems, [id]: record };
            save();

            return structuredClone(record);
        },
        removePlanItem: async (tenantId, id) =>
        {
            if (ofTenant(state.planItems, tenantId, id) === undefined)
            {
                return false;
            }

            const { [id]: _removed, ...rest } = state.planItems;

            state.planItems = rest;
            save();

            return true;
        },
        getPlanItem: async (tenantId, id) =>
        {
            const found = ofTenant(state.planItems, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listPlanItems: async (tenantId, channel) =>
            orderedPlan(Object.values(state.planItems).filter((item) => item.tenantId === tenantId && sameChannel(item.channel, channel))).map((item) => structuredClone(item)),
        planItemsOfThread: async (tenantId, threadId) =>
            orderedPlan(Object.values(state.planItems).filter((item) => item.tenantId === tenantId && item.threadId === threadId)).map((item) => structuredClone(item)),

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
