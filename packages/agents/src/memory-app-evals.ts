import type { EvalCase, EvalRun } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { MarketplaceStore } from "./store-marketplace";

/**
 * 메모리 DB 의 평가 케이스와 평가 실행(7d-4). 패키지의 것이고 조직을 가리지 않는 전역 표다. Postgres 의 `app_eval_case` · `app_eval_run` 과 같은 규칙이다.
 *
 * ⚠ 턴은 Postgres 와 같게 세운다. 같은 때면 번호의 바이트 차례다.
 */
export type AppEvalMethods = "saveEvalCase" | "listEvalCases" | "deleteEvalCase" | "saveEvalRun" | "getEvalRun" | "listEvalRuns";

const byteOrder = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

export const memoryAppEvals = (state: LedgerState, save: () => void): Pick<MarketplaceStore, AppEvalMethods> => ({
    saveEvalCase: async (evalCase) =>
    {
        const { now, ...fields } = evalCase;
        const record: EvalCase = { ...fields, expectTools: [...fields.expectTools], createdAt: state.evalCases[evalCase.id]?.createdAt ?? now };

        state.evalCases[evalCase.id] = record;
        save();

        return structuredClone(record);
    },
    listEvalCases: async (bundleId) =>
        Object.values(state.evalCases)
            .filter((row) => row.bundleId === bundleId)
            .sort((left, right) => byteOrder(left.createdAt, right.createdAt) || byteOrder(left.id, right.id))
            .map((row) => structuredClone(row)),
    deleteEvalCase: async (bundleId, id) =>
    {
        if (state.evalCases[id]?.bundleId !== bundleId)
        {
            return false;
        }

        delete state.evalCases[id];
        save();

        return true;
    },
    saveEvalRun: async (run) =>
    {
        const record: EvalRun = structuredClone(run);

        state.evalRuns[run.id] = record;
        save();

        return structuredClone(record);
    },
    getEvalRun: async (id) =>
    {
        const found = state.evalRuns[id];

        return found === undefined ? undefined : structuredClone(found);
    },
    listEvalRuns: async (bundleId) =>
        Object.values(state.evalRuns)
            .filter((row) => row.bundleId === bundleId)
            .sort((left, right) => byteOrder(right.startedAt, left.startedAt) || byteOrder(left.id, right.id))
            .map((row) => structuredClone(row)),
});
