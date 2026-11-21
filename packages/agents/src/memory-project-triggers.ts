import { ofTenant, type LedgerState } from "./ledger";
import type { ProjectTrigger } from "./project-trigger";
import type { Store } from "./store";
import { sameActor } from "./roster";

export type ProjectTriggerLedger = Pick<Store, "listProjectTriggers" | "getProjectTrigger" | "addProjectTriggers" | "updateProjectTrigger" | "getProjectTriggerSecret" | "setProjectTriggerSecret" | "setTriggerSubscription" | "claimTriggerRun">;

/**
 * 메모리 DB 의 프로젝트 트리거(2026-11-18). 에이전트를 프로젝트에서 빼면 그 줄도 지우는 일은 `memory-projects.ts` 의 `removeFromProject` 가 한다.
 *
 * ⚠ 줄의 에이전트는 그 프로젝트에 초대한 에이전트여야 한다. Postgres 의 외래 키(`project_invitee` 를 가리킨다)와 같은 규칙이다.
 * ⚠ 같은 줄의 같은 실행 번호는 한 번만 받는다. Postgres 의 유일 제약과 같은 규칙이다.
 */
export const memoryProjectTriggers = (state: LedgerState, save: () => void): ProjectTriggerLedger =>
{
    const invited = (tenantId: string, projectId: string, instanceId: string): boolean =>
        ofTenant(state.projects, tenantId, projectId) !== undefined
        && (state.invitees[projectId] ?? []).some((row) => sameActor(row, { type: "instance", instanceId }));

    const ofTenantTriggers = (tenantId: string): ReadonlyArray<ProjectTrigger> =>
        Object.values(state.projectTriggers).filter((row) => row.tenantId === tenantId);

    return {
        listProjectTriggers: async (tenantId, projectId) =>
            ofTenantTriggers(tenantId)
                .filter((row) => projectId === undefined || row.projectId === projectId)
                .map((row) => structuredClone(row)),
        getProjectTrigger: async (tenantId, id) =>
        {
            const found = ofTenant(state.projectTriggers, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        addProjectTriggers: async (tenantId, triggers) =>
        {
            if (!triggers.every((row) => invited(tenantId, row.projectId, row.instanceId) && state.projectTriggers[row.id] === undefined))
            {
                return undefined;
            }

            const added = triggers.map((row): ProjectTrigger => ({ ...row, tenantId, updatedAt: row.createdAt }));

            for (const row of added)
            {
                state.projectTriggers[row.id] = row;
            }

            save();

            return structuredClone(added);
        },
        updateProjectTrigger: async (tenantId, id, patch, now) =>
        {
            const found = ofTenant(state.projectTriggers, tenantId, id);

            if (found === undefined)
            {
                return undefined;
            }

            const next: ProjectTrigger = {
                ...found,
                ...(patch.enabled === undefined ? {} : { enabled: patch.enabled }),
                ...(patch.message === undefined ? {} : { message: patch.message }),
                ...(patch.cron === undefined ? {} : { cron: patch.cron }),
                ...(patch.timezone === undefined ? {} : { timezone: patch.timezone }),
                updatedAt: now,
            };

            state.projectTriggers[id] = next;
            save();

            return structuredClone(next);
        },
        getProjectTriggerSecret: async (tenantId, id) => ofTenant(state.triggerSecrets, tenantId, id)?.secret,
        setProjectTriggerSecret: async (tenantId, id, secret) =>
        {
            // ⚠ 비밀은 웹훅 · 앱 이벤트 줄만 갖는다. Postgres 의 검사(`project_trigger_secret_check`)와 같다
            const kind = ofTenant(state.projectTriggers, tenantId, id)?.kind;

            if (kind !== "webhook" && kind !== "app_event")
            {
                return false;
            }

            state.triggerSecrets[id] = { tenantId, secret };
            save();

            return true;
        },
        setTriggerSubscription: async (tenantId, id, subscription) =>
        {
            const found = ofTenant(state.projectTriggers, tenantId, id);

            if (found?.kind !== "app_event")
            {
                return undefined;
            }

            const { subscription: _old, ...rest } = found;
            const next: ProjectTrigger = subscription === null ? rest : { ...rest, subscription };

            state.projectTriggers[id] = next;
            save();

            return structuredClone(next);
        },
        claimTriggerRun: async (tenantId, run) =>
        {
            if (ofTenant(state.projectTriggers, tenantId, run.triggerId) === undefined || state.triggerRuns.some((row) => row.triggerId === run.triggerId && row.key === run.key))
            {
                return false;
            }

            state.triggerRuns = [...state.triggerRuns, { tenantId, ...run }];
            save();

            return true;
        },
    };
};
