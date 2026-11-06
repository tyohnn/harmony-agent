import type { DeploymentRun, Instance } from "@os-playground/agents";
import { ofTenant, type LedgerState } from "./ledger";
import { usableEnvironment } from "./memory-environments";
import type { Store } from "./store";

export type DeploymentLedger = Pick<Store, "updateInstance" | "startRun" | "settleRun" | "listRuns" | "setHookSecret" | "getHookSecret">;

/**
 * 메모리 장부의 배포 깨우기(8단계): 상태 바꾸기, 실행 기록, 들어오는 웹훅의 비밀. 고용 · 읽기는 `memory-store.ts` 에 있다.
 *
 * ⚠ 같은 배포의 같은 예약 시각과 같은 웹훅 사건 번호는 한 번만 실행으로 잡는다. Postgres 의 부분 유일 색인과 같은 규칙이다.
 * ⚠ 보관한 배포는 바꾸지 않고 `archived` 를 돌려준다. 그 테넌트의 보관하지 않은 환경이 아니면 바꾸지 않고 `undefined` 다.
 */
export const memoryDeployments = (state: LedgerState, save: () => void): DeploymentLedger => ({
    updateInstance: async (tenantId, id, patch, now) =>
    {
        const found = ofTenant(state.instances, tenantId, id);

        if (found === undefined || found.status === "archived")
        {
            return found === undefined ? undefined : "archived";
        }

        if (patch.environmentId !== undefined && !usableEnvironment(state, tenantId, patch.environmentId))
        {
            return undefined;
        }

        const { pausedReason: _cleared, ...rest } = found;
        const reason = patch.pausedReason === undefined ? found.pausedReason : (patch.pausedReason ?? undefined);
        const next: Instance = {
            ...rest,
            ...(reason === undefined ? {} : { pausedReason: reason }),
            ...(patch.status === undefined ? {} : { status: patch.status, statusChangedAt: now }),
            ...(patch.hookTarget === undefined ? {} : { hookTarget: patch.hookTarget }),
            ...(patch.environmentId === undefined ? {} : { environmentId: patch.environmentId }),
        };

        state.instances[id] = next;
        save();

        return structuredClone(next);
    },

    startRun: async (tenantId, run) =>
    {
        const taken = state.runs.some((row) => row.deploymentId === run.deploymentId
            && ((run.scheduledAt !== undefined && row.scheduledAt === run.scheduledAt) || (run.eventId !== undefined && row.eventId === run.eventId)));

        if (ofTenant(state.instances, tenantId, run.deploymentId) === undefined || taken)
        {
            return undefined;
        }

        const record: DeploymentRun = { ...run, tenantId, status: "started" };

        state.runs = [...state.runs, record];
        save();

        return { ...record };
    },
    settleRun: async (tenantId, id, outcome, now) =>
    {
        const index = state.runs.findIndex((row) => row.id === id && row.tenantId === tenantId && row.status === "started");
        const found = state.runs[index];

        if (found === undefined)
        {
            return undefined;
        }

        const settled: DeploymentRun = "sessionId" in outcome
            ? { ...found, status: "succeeded", sessionId: outcome.sessionId, settledAt: now }
            : { ...found, status: "failed", error: { ...outcome.error }, settledAt: now };

        state.runs = state.runs.map((row, at) => (at === index ? settled : row));
        save();

        return structuredClone(settled);
    },
    listRuns: async (tenantId, deploymentId, limit) =>
        state.runs
            .map((row, order) => ({ row, order }))
            .filter(({ row }) => row.tenantId === tenantId && row.deploymentId === deploymentId)
            .sort((left, right) => right.row.startedAt.localeCompare(left.row.startedAt) || right.order - left.order)
            .slice(0, limit)
            .map(({ row }) => structuredClone(row)),
    setHookSecret: async (tenantId, deploymentId, secret, now) =>
    {
        if (ofTenant(state.instances, tenantId, deploymentId) === undefined)
        {
            return false;
        }

        state.hookSecrets[deploymentId] = { tenantId, secret, createdAt: now };
        save();

        return true;
    },
    getHookSecret: async (tenantId, deploymentId) => ofTenant(state.hookSecrets, tenantId, deploymentId)?.secret,
});
