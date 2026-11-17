import type { LedgerState } from "./ledger";
import type { ProxyTurnRecord, ProxyTurnStore } from "./store-proxy-turns";
import type { SystemTurnRecord, SystemTurnStore } from "./store-system-turns";

/**
 * 메모리 DB 의 턴 DB(`os` 창구 · 대리 창구). 상태(`LedgerState`)에 두지 않아 파일 DB 도 디스크에 적지 않는다. 턴은 짧게 살고, 서버가 다시 실행되면 실행되는 턴도
 * 함께 사라지기 때문이다. 창구와 턴이 한 프로세스에서 실행되는 로컬에서는 이것으로 충분하다.
 *
 * ⚠ 파일 DB 는 다른 프로세스(콘솔)가 파일을 바꾸면 메모리 DB 를 다시 짓는다. 그때 실행되는 턴을 잃지 않게 턴의 선반(`TurnShelf`)을 갈고리로
 *    받아 다시 지어도 같은 선반을 쓴다.
 */
export interface ShelvedTurn
{
    readonly tenantId: string;
    readonly record: SystemTurnRecord;
    readonly calls: Map<string, { key: string | undefined; held: boolean }>;
    readonly approvals: Array<string>;
}

/** 실행되는 턴을 두는 곳. 창구마다 턴 번호 → 턴 */
export interface TurnShelf
{
    readonly system: Map<string, ShelvedTurn>;
    readonly proxy: Map<string, { readonly tenantId: string; readonly record: ProxyTurnRecord }>;
}

export const turnShelf = (): TurnShelf => ({ system: new Map(), proxy: new Map() });

export const memorySystemTurns = (state: LedgerState, shelf: TurnShelf = turnShelf()): SystemTurnStore & ProxyTurnStore =>
{
    const turns = shelf.system;
    // ⚠ 세션을 삭제했으면 그 세션의 턴도 없는 것이다
    const turnOf = (tenantId: string, turnId: string): ShelvedTurn | undefined =>
    {
        const turn = turns.get(turnId);

        return turn !== undefined && turn.tenantId === tenantId && state.sessions[turn.record.sessionId]?.tenantId === tenantId ? turn : undefined;
    };

    return {
        openSystemTurn: async (tenantId, record) =>
        {
            if (state.sessions[record.sessionId]?.tenantId !== tenantId || turns.has(record.turnId))
            {
                return false;
            }

            turns.set(record.turnId, { tenantId, record: structuredClone(record), calls: new Map(), approvals: [] });

            return true;
        },
        getSystemTurn: async (tenantId, sessionId, turnId, now) =>
        {
            const turn = turnOf(tenantId, turnId);

            return turn === undefined || turn.record.sessionId !== sessionId || Date.parse(turn.record.expiresAt) <= now.getTime() ? undefined : structuredClone(turn.record);
        },
        closeSystemTurn: async (tenantId, turnId) =>
        {
            if (turns.get(turnId)?.tenantId === tenantId)
            {
                turns.delete(turnId);
            }
        },
        expectSystemCall: async (tenantId, turnId, toolUseId, key, held) =>
        {
            turnOf(tenantId, turnId)?.calls.set(toolUseId, { key, held });
        },
        holdSystemCall: async (tenantId, turnId, toolUseId, held) =>
        {
            const call = turnOf(tenantId, turnId)?.calls.get(toolUseId);

            if (call !== undefined)
            {
                call.held = held;
            }
        },
        settleSystemCall: async (tenantId, turnId, toolUseId) =>
        {
            turnOf(tenantId, turnId)?.calls.delete(toolUseId);
        },
        takeSystemCall: async (tenantId, turnId, toolUseId, key) =>
        {
            const turn = turnOf(tenantId, turnId);
            const call = turn?.calls.get(toolUseId);

            if (turn === undefined || call === undefined || call.held || (key !== undefined && call.key !== key))
            {
                return false;
            }

            turn.calls.delete(toolUseId);

            return true;
        },
        approveSystemCall: async (tenantId, turnId, key) =>
        {
            turnOf(tenantId, turnId)?.approvals.push(key);
        },
        takeSystemApproval: async (tenantId, turnId, key) =>
        {
            const approvals = turnOf(tenantId, turnId)?.approvals;
            const index = approvals === undefined ? -1 : approvals.indexOf(key);

            if (approvals === undefined || index < 0)
            {
                return false;
            }

            approvals.splice(index, 1);

            return true;
        },
        openProxyTurn: async (tenantId, record) =>
        {
            if (state.sessions[record.sessionId]?.tenantId !== tenantId || shelf.proxy.has(record.turnId))
            {
                return false;
            }

            shelf.proxy.set(record.turnId, { tenantId, record: { ...record } });

            return true;
        },
        getProxyTurn: async (tenantId, sessionId, turnId, now) =>
        {
            const turn = shelf.proxy.get(turnId);
            const live = turn !== undefined && turn.tenantId === tenantId && turn.record.sessionId === sessionId && state.sessions[sessionId]?.tenantId === tenantId && Date.parse(turn.record.expiresAt) > now.getTime();

            return live ? { ...turn.record } : undefined;
        },
        closeProxyTurn: async (tenantId, turnId) =>
        {
            if (shelf.proxy.get(turnId)?.tenantId === tenantId)
            {
                shelf.proxy.delete(turnId);
            }
        },
    };
};
