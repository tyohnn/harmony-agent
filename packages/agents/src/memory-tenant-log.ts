import type { LedgerState } from "./ledger";
import type { TenantLogStore } from "./store-tenant-log";

/**
 * 메모리 DB 의 이벤트 로그와 커서(2026-11-19). 파일 DB 는 같은 상태를 디스크에 적는다.
 *
 * ⚠ 덧붙이기는 기다림 없이 머리 번호를 올리고 줄을 더한다. 한 프로세스 안에서는 그 사이에 다른 덧붙이기가 끼지 못해 번호가 겹치거나 비지 않는다.
 */
const cursorKey = (consumer: string, tenantId: string): string => `${consumer}\u0000${tenantId}`;

const DEFAULT_LIMIT = 100;

export const memoryTenantLog = (state: LedgerState, save: () => void): TenantLogStore => ({
    appendTenantEvent: async (tenantId, event) =>
    {
        const log = state.tenantLog[tenantId] ?? { head: 0, events: [] };
        const appended = { seq: log.head + 1, at: event.at, kind: event.kind, topics: [...event.topics] };

        state.tenantLog[tenantId] = { head: appended.seq, events: [...log.events, appended] };
        save();

        return structuredClone(appended);
    },
    readTenantEvents: async (tenantId, after, limit = DEFAULT_LIMIT) =>
    {
        const log = state.tenantLog[tenantId] ?? { head: 0, events: [] };
        const events = log.events.filter((event) => event.seq > after).slice(0, Math.max(0, limit));
        // ⚠ 번호는 빈틈이 없다. 커서 바로 뒤의 번호가 없으면 지운 것이고, 커서가 머리보다 앞서면 이 조직의 커서가 아니다
        const missing = after < log.head && events[0]?.seq !== after + 1;

        const reset = missing || after > log.head;

        return { events: reset ? [] : structuredClone(events), head: log.head, reset, through: reset ? after : events.at(-1)?.seq ?? after };
    },
    pruneTenantEvents: async (before) =>
    {
        let removed = 0;

        for (const [tenantId, log] of Object.entries(state.tenantLog))
        {
            const kept = log.events.filter((event) => event.at >= before);

            removed += log.events.length - kept.length;
            state.tenantLog[tenantId] = { head: log.head, events: kept };
        }

        save();

        return removed;
    },
    readLogCursor: async (consumer, tenantId) => state.logCursors[cursorKey(consumer, tenantId)] ?? 0,
    advanceLogCursor: async (consumer, tenantId, from, to) =>
    {
        const key = cursorKey(consumer, tenantId);

        if ((state.logCursors[key] ?? 0) !== from)
        {
            return false;
        }

        state.logCursors[key] = to;
        save();

        return true;
    },
});
