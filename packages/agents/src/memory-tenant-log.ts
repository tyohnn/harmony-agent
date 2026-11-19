import type { LedgerHooks, LedgerState } from "./ledger";
import type { TenantLogStore } from "./store-tenant-log";

/**
 * 메모리 DB 의 이벤트 로그와 커서(2026-11-19). 이벤트는 갈고리(`appendTenantLog`)에 두고, 파일 DB 는 조직마다 덧붙이기만 하는 파일에 한 줄씩 적는다.
 *
 * ⚠ **덧붙이기는 상태(`save`)를 다시 쓰지 않는다.** 파일 DB 의 상태 파일은 쓸 때마다 통째로 다시 쓰므로, 이벤트마다 쓰면 쓰기가 몰릴 때 서버가 멈춘다.
 *    상태에는 보관 기한으로 지울 때의 머리 번호(`logHeads`)와 소비자의 커서만 둔다.
 * ⚠ 덧붙이기는 기다림 없이 머리 번호를 읽고 줄을 더한다. 한 프로세스 안에서는 그 사이에 다른 덧붙이기가 끼지 못해 번호가 겹치거나 비지 않는다.
 */
const cursorKey = (consumer: string, tenantId: string): string => `${consumer}\u0000${tenantId}`;

const DEFAULT_LIMIT = 100;

type LogHooks = Pick<LedgerHooks, "appendTenantLog" | "readTenantLog" | "replaceTenantLog" | "tenantLogs">;

export const memoryTenantLog = (state: LedgerState, hooks: LogHooks, save: () => void): TenantLogStore =>
{
    const headOf = (tenantId: string, events: ReadonlyArray<{ readonly seq: number }>): number => Math.max(state.logHeads[tenantId] ?? 0, events.at(-1)?.seq ?? 0);

    return {
        appendTenantEvent: async (tenantId, event) =>
        {
            const appended = { seq: headOf(tenantId, hooks.readTenantLog(tenantId)) + 1, at: event.at, kind: event.kind, topics: [...event.topics] };

            hooks.appendTenantLog(tenantId, appended);

            return structuredClone(appended);
        },
        readTenantEvents: async (tenantId, after, limit = DEFAULT_LIMIT) =>
        {
            const log = hooks.readTenantLog(tenantId);
            const head = headOf(tenantId, log);
            const events = log.filter((event) => event.seq > after).slice(0, Math.max(0, limit));
            // ⚠ 번호는 빈틈이 없다. 커서 바로 뒤의 번호가 없으면 지운 것이고, 커서가 머리보다 앞서면 이 조직의 커서가 아니다
            const reset = (after < head && events[0]?.seq !== after + 1) || after > head;

            return { events: reset ? [] : events, head, reset, through: reset ? after : events.at(-1)?.seq ?? after };
        },
        pruneTenantEvents: async (before) =>
        {
            let removed = 0;

            for (const tenantId of hooks.tenantLogs())
            {
                const log = hooks.readTenantLog(tenantId);
                const kept = log.filter((event) => event.at >= before);

                if (kept.length < log.length)
                {
                    removed += log.length - kept.length;
                    state.logHeads[tenantId] = headOf(tenantId, log);
                    hooks.replaceTenantLog(tenantId, kept);
                }
            }

            if (removed > 0)
            {
                save();
            }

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
    };
};
