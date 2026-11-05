import type { Computer } from "./computer";
import type { Environment } from "./environment";
import { ofTenant, type LedgerState } from "./ledger";
import type { NewEnvironment, Store } from "./store";

export type EnvironmentLedger = Pick<
    Store,
    "createEnvironment" | "ensureDefaultEnvironment" | "defaultEnvironment" | "getEnvironment" | "listEnvironments" | "updateEnvironment" | "archiveEnvironment" | "deleteEnvironment" | "saveComputer" | "getComputer"
>;

/**
 * 메모리 장부의 환경과 배포의 컴퓨터(13단계). 배포 · 세션이 환경을 가리키는 규칙(그 테넌트의 보관하지 않은 환경)은 `memory-store.ts` 의 고용 ·
 * 세션 열기와 `memory-deployments.ts` 의 고침이 이 파일의 `usableEnvironment` 로 지킨다.
 *
 * ⚠ 기본 환경은 조직마다 하나다. Postgres 의 부분 유일 색인 `(tenant_id) where is_default` 와 같은 규칙이다.
 * ⚠ 컴퓨터는 배포 번호가 열쇠라 배포마다 한 줄이다. 배포를 지우는 연산은 아직 없다.
 */
const byCreation = (left: Environment, right: Environment): number => left.createdAt.localeCompare(right.createdAt) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

const recordOf = (tenantId: string, environment: NewEnvironment, isDefault: boolean): Environment => ({
    id: environment.id,
    tenantId,
    name: environment.name,
    ...(environment.description === undefined ? {} : { description: environment.description }),
    config: structuredClone(environment.config),
    computer: structuredClone(environment.computer),
    isDefault,
    createdAt: environment.now,
    updatedAt: environment.now,
});

/** 배포 · 세션이 새로 가리킬 수 있는 환경인지. 그 테넌트의 것이고 보관하지 않았어야 한다 */
export const usableEnvironment = (state: LedgerState, tenantId: string, id: string): boolean =>
{
    const found = ofTenant(state.environments, tenantId, id);

    return found !== undefined && found.archivedAt === undefined;
};

export const memoryEnvironments = (state: LedgerState, save: () => void): EnvironmentLedger =>
{
    const defaultOf = (tenantId: string): Environment | undefined => Object.values(state.environments).find((row) => row.tenantId === tenantId && row.isDefault);

    const put = (record: Environment): Environment =>
    {
        state.environments[record.id] = record;
        save();

        return structuredClone(record);
    };

    return {
        createEnvironment: async (tenantId, environment) => put(recordOf(tenantId, environment, false)),
        ensureDefaultEnvironment: async (tenantId, environment) =>
        {
            const found = defaultOf(tenantId);

            return found === undefined ? put(recordOf(tenantId, environment, true)) : structuredClone(found);
        },
        defaultEnvironment: async (tenantId) =>
        {
            const found = defaultOf(tenantId);

            return found === undefined ? undefined : structuredClone(found);
        },
        getEnvironment: async (tenantId, id) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            return found === undefined ? undefined : structuredClone(found);
        },
        listEnvironments: async (tenantId) => Object.values(state.environments).filter((row) => row.tenantId === tenantId).sort(byCreation).map((row) => structuredClone(row)),
        updateEnvironment: async (tenantId, id, patch, now) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            if (found === undefined || found.archivedAt !== undefined)
            {
                return found === undefined ? undefined : "archived";
            }

            const { description: _replaced, ...rest } = found;
            const description = patch.description === undefined ? found.description : (patch.description ?? undefined);

            return put({
                ...rest,
                ...(description === undefined ? {} : { description }),
                ...(patch.name === undefined ? {} : { name: patch.name }),
                ...(patch.config === undefined ? {} : { config: structuredClone(patch.config) }),
                ...(patch.computer === undefined ? {} : { computer: structuredClone(patch.computer) }),
                updatedAt: now,
            });
        },
        archiveEnvironment: async (tenantId, id, now) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            if (found === undefined || found.isDefault)
            {
                return found === undefined ? undefined : "default";
            }

            return found.archivedAt === undefined ? put({ ...found, archivedAt: now, updatedAt: now }) : structuredClone(found);
        },
        deleteEnvironment: async (tenantId, id) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            if (found === undefined || found.isDefault)
            {
                return found === undefined ? undefined : "default";
            }

            const used = Object.values(state.instances).some((row) => row.environmentId === id) || Object.values(state.sessions).some((row) => row.environmentId === id);

            if (used)
            {
                return "in_use";
            }

            delete state.environments[id];
            save();

            return "deleted";
        },

        saveComputer: async (tenantId, computer) =>
        {
            if (ofTenant(state.instances, tenantId, computer.deploymentId) === undefined)
            {
                return undefined;
            }

            const record: Computer = { ...structuredClone(computer), tenantId };

            state.computers[computer.deploymentId] = record;
            save();

            return structuredClone(record);
        },
        getComputer: async (tenantId, deploymentId) =>
        {
            const found = ofTenant(state.computers, tenantId, deploymentId);

            return found === undefined ? undefined : structuredClone(found);
        },
    };
};
