import type { Computer } from "./computer";
import type { Environment } from "./environment";
import { secretsView } from "./environment-secrets";
import { ofTenant, type LedgerState } from "./ledger";
import type { NewEnvironment, Store } from "./store";

export type EnvironmentLedger = Pick<
    Store,
    "createEnvironment" | "ensureDefaultEnvironment" | "defaultEnvironment" | "getEnvironment" | "listEnvironments" | "updateEnvironment" | "archiveEnvironment" | "deleteEnvironment" | "environmentSecrets" | "saveComputer" | "getComputer"
>;

/**
 * 메모리 DB 의 환경과 고용한 에이전트의 컴퓨터(13단계). 고용한 에이전트 · 세션이 환경을 가리키는 규칙(그 테넌트의 보관하지 않은 환경)은 `memory-store.ts` 의 고용 ·
 * 세션 열기와 `memory-deployments.ts` 의 고침이 이 파일의 `usableEnvironment` 로 지킨다.
 *
 * ⚠ 기본 환경은 (조직, 사람)마다 하나다. Postgres 의 부분 유일 색인 `(tenant_id, created_by) where is_default` 와 같은 규칙이다(2026-11-19).
 * ⚠ 컴퓨터는 고용한 에이전트 번호가 키라 고용한 에이전트마다 한 줄이다. 고용한 에이전트를 삭제하는 연산은 아직 없다.
 */
const byCreation = (left: Environment, right: Environment): number => left.createdAt.localeCompare(right.createdAt) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

const recordOf = (tenantId: string, environment: NewEnvironment, isDefault: boolean): Environment => ({
    id: environment.id,
    tenantId,
    name: environment.name,
    ...(environment.description === undefined ? {} : { description: environment.description }),
    config: structuredClone(environment.config),
    computer: structuredClone(environment.computer),
    hosting: environment.hosting ?? "cloud",
    metadata: structuredClone(environment.metadata ?? {}),
    secrets: secretsView(environment.sealedSecrets),
    createdBy: environment.createdBy,
    isDefault,
    createdAt: environment.now,
    updatedAt: environment.now,
});

/**
 * DB 에서 꺼낸 줄의 복사본. 호스팅 · 메타데이터 칸이 생기기 전에 적힌 줄(파일 DB)에는 그 칸이 없어 기본값(클라우드 · 빈 메타데이터)을 채운다.
 * ⚠ 채우지 않으면 창구의 답을 읽는 쪽이 모양이 틀렸다고 보고 목록 전체를 비운다.
 */
const view = (row: Environment): Environment => ({ ...structuredClone(row), hosting: row.hosting ?? "cloud", metadata: structuredClone(row.metadata ?? {}), secrets: structuredClone(row.secrets ?? secretsView(undefined)) });

/** 고용한 에이전트 · 세션이 새로 가리킬 수 있는 환경인지. 그 테넌트의 것이고 보관하지 않았어야 한다 */
export const usableEnvironment = (state: LedgerState, tenantId: string, id: string): boolean =>
{
    const found = ofTenant(state.environments, tenantId, id);

    return found !== undefined && found.archivedAt === undefined;
};

export const memoryEnvironments = (state: LedgerState, save: () => void): EnvironmentLedger =>
{
    const defaultOf = (tenantId: string, createdBy: string): Environment | undefined =>
        Object.values(state.environments).find((row) => row.tenantId === tenantId && row.createdBy === createdBy && row.isDefault);

    /** 봉인한 비밀은 환경의 줄과 따로 둔다. 환경을 읽는 길은 이름만 든 모양(`secretsView`)을 싣는다 */
    const keepSecrets = (id: string, secrets: NewEnvironment["sealedSecrets"]): Environment["secrets"] =>
    {
        if (secrets !== undefined)
        {
            state.environmentSecrets[id] = structuredClone(secrets);
        }

        return secretsView(secrets);
    };

    const put = (record: Environment): Environment =>
    {
        state.environments[record.id] = record;
        save();

        return view(record);
    };

    return {
        createEnvironment: async (tenantId, environment) =>
        {
            keepSecrets(environment.id, environment.sealedSecrets);

            return put(recordOf(tenantId, environment, false));
        },
        ensureDefaultEnvironment: async (tenantId, environment) =>
        {
            const found = defaultOf(tenantId, environment.createdBy);

            if (found !== undefined)
            {
                return view(found);
            }

            keepSecrets(environment.id, environment.sealedSecrets);

            return put(recordOf(tenantId, environment, true));
        },
        defaultEnvironment: async (tenantId, createdBy) =>
        {
            const found = defaultOf(tenantId, createdBy);

            return found === undefined ? undefined : view(found);
        },
        getEnvironment: async (tenantId, id) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            return found === undefined ? undefined : view(found);
        },
        listEnvironments: async (tenantId, createdBy) =>
            Object.values(state.environments).filter((row) => row.tenantId === tenantId && row.createdBy === createdBy).sort(byCreation).map(view),
        updateEnvironment: async (tenantId, id, patch, now) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            if (found === undefined || found.archivedAt !== undefined)
            {
                return found === undefined ? undefined : "archived";
            }

            const { description: _replaced, ...rest } = view(found);
            const description = patch.description === undefined ? found.description : (patch.description ?? undefined);

            return put({
                ...rest,
                ...(description === undefined ? {} : { description }),
                ...(patch.name === undefined ? {} : { name: patch.name }),
                ...(patch.config === undefined ? {} : { config: structuredClone(patch.config) }),
                ...(patch.computer === undefined ? {} : { computer: structuredClone(patch.computer) }),
                ...(patch.metadata === undefined ? {} : { metadata: structuredClone(patch.metadata) }),
                ...(patch.sealedSecrets === undefined ? {} : { secrets: keepSecrets(id, patch.sealedSecrets) }),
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

            return found.archivedAt === undefined ? put({ ...found, archivedAt: now, updatedAt: now }) : view(found);
        },
        deleteEnvironment: async (tenantId, id) =>
        {
            const found = ofTenant(state.environments, tenantId, id);

            if (found === undefined || found.isDefault)
            {
                return found === undefined ? undefined : "default";
            }

            const used = Object.values(state.agentInstances).some((row) => row.environmentId === id) || Object.values(state.sessions).some((row) => row.environmentId === id);

            if (used)
            {
                return "in_use";
            }

            delete state.environments[id];
            delete state.environmentSecrets[id];
            save();

            return "deleted";
        },
        environmentSecrets: async (tenantId, id) =>
        {
            if (ofTenant(state.environments, tenantId, id) === undefined)
            {
                return undefined;
            }

            return structuredClone(state.environmentSecrets[id] ?? { env_vars: [], network: [] });
        },

        saveComputer: async (tenantId, computer) =>
        {
            if (ofTenant(state.agentInstances, tenantId, computer.deploymentId) === undefined)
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
