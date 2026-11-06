import type { LedgerState } from "./ledger";
import type { SystemTurnRecord, SystemTurnStore } from "./store-system-turns";

/**
 * 메모리 장부의 `os` 창구 차례 장부. 상태(`LedgerState`)에 두지 않아 파일 장부도 디스크에 적지 않는다. 차례는 짧게 살고, 서버가 다시 뜨면 도는 차례도
 * 함께 사라지기 때문이다. 창구와 차례가 한 프로세스에서 도는 로컬에서는 이것으로 충분하다.
 *
 * ⚠ 파일 장부는 다른 프로세스(콘솔)가 파일을 바꾸면 메모리 장부를 다시 짓는다. 그때 도는 차례를 잃지 않게 차례의 선반(`SystemTurnShelf`)을 갈고리로
 *    받아 다시 지어도 같은 선반을 쓴다.
 */
export interface ShelvedTurn
{
    readonly tenantId: string;
    readonly record: SystemTurnRecord;
    readonly calls: Map<string, { key: string | undefined; held: boolean }>;
    readonly approvals: Array<string>;
}

/** 도는 차례를 두는 자리. 차례 번호 → 차례 */
export type SystemTurnShelf = Map<string, ShelvedTurn>;

export const systemTurnShelf = (): SystemTurnShelf => new Map();

export const memorySystemTurns = (state: LedgerState, turns: SystemTurnShelf = systemTurnShelf()): SystemTurnStore =>
{
    // ⚠ 세션을 지웠으면 그 세션의 차례도 없는 것이다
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
    };
};
