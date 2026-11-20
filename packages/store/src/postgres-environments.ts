import {
    emptySecrets,
    secretsView,
    type CloudConfig,
    type Computer,
    type ComputerHostKind,
    type ComputerSpec,
    type ComputerStatus,
    type Environment,
    type EnvironmentSpec,
    type Hosting,
    type Metadata,
    type NewEnvironment,
    type StoredEnvironmentSecrets,
    type Store,
} from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 환경과 고용한 에이전트의 컴퓨터(13단계). `postgres-store.ts` 가 같은 풀(`postgres-db.ts`)을 넘겨 이 메서드들을 DB 에 펼친다.
 * 고용한 에이전트 · 세션이 환경을 가리키는 칸은 `postgres-instances.ts` 와 `postgres-store.ts` 가 읽고 쓴다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 기본 환경은 부분 유일 색인 `environment_default` 가 (조직, 사람)마다 하나로 지킨다(`20261119010000`). 둘이 함께 세워도 하나만 들어간다(`on conflict do nothing`).
 * ⚠ 목록 · 기본 환경은 만든 사람(`created_by`)으로 좁힌다. 번호로 읽기는 조직으로만 좁히고, 사람에게 보일지는 커널이 정한다.
 * ⚠ 삭제하기는 환경 행을 `for update` 로 잡고 가리키는 고용한 에이전트 · 세션을 센다. 그사이 고용이 같은 환경을 가리키면 외래 키가 한 번 더 막는다.
 */
interface EnvironmentRow
{
    id: string;
    tenant_id: string;
    name: string;
    description: string | null;
    config: CloudConfig;
    computer: ComputerSpec;
    hosting: Hosting;
    metadata: Metadata;
    /** 봉인한 비밀. 밖으로는 `secretsView` 로 이름만 낸다 */
    secrets: StoredEnvironmentSecrets | null;
    created_by: string;
    is_default: boolean;
    created_at: Date;
    updated_at: Date;
    archived_at: Date | null;
}

interface ComputerRow
{
    deployment_id: string;
    tenant_id: string;
    environment_id: string;
    host: ComputerHostKind;
    location: string;
    status: ComputerStatus;
    spec: EnvironmentSpec;
    booted_at: Date;
    updated_at: Date;
}

const toEnvironment = (row: EnvironmentRow): Environment => ({
    id: row.id,
    tenantId: row.tenant_id,
    name: row.name,
    ...(row.description === null ? {} : { description: row.description }),
    config: row.config,
    computer: row.computer,
    hosting: row.hosting,
    metadata: row.metadata,
    secrets: secretsView(row.secrets ?? undefined),
    createdBy: row.created_by,
    isDefault: row.is_default,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.archived_at === null ? {} : { archivedAt: iso(row.archived_at) }),
});

const toComputer = (row: ComputerRow): Computer => ({
    tenantId: row.tenant_id,
    deploymentId: row.deployment_id,
    environmentId: row.environment_id,
    host: row.host,
    location: row.location,
    status: row.status,
    spec: row.spec,
    bootedAt: iso(row.booted_at),
    updatedAt: iso(row.updated_at),
});

type EnvironmentMethods =
    | "createEnvironment" | "ensureDefaultEnvironment" | "defaultEnvironment" | "getEnvironment" | "listEnvironments" | "updateEnvironment" | "archiveEnvironment" | "deleteEnvironment" | "environmentSecrets"
    | "saveComputer" | "getComputer";

const INSERT = `insert into os.environment (id, tenant_id, name, description, config, computer, hosting, metadata, secrets, created_by, is_default, created_at, updated_at)`;

const values = (tenantId: string, environment: NewEnvironment): ReadonlyArray<unknown> =>
    [environment.id, tenantId, environment.name, environment.description ?? null, JSON.stringify(environment.config), JSON.stringify(environment.computer), environment.hosting ?? "cloud", JSON.stringify(environment.metadata ?? {}), JSON.stringify(environment.sealedSecrets ?? emptySecrets()), environment.createdBy, environment.now];

export const postgresEnvironments = ({ rows, transaction }: Database): Pick<Store, EnvironmentMethods> =>
{
    const defaultOf = async (tenantId: string, createdBy: string): Promise<Environment | undefined> =>
    {
        const [row] = await rows<EnvironmentRow>("select * from os.environment where tenant_id = $1 and created_by = $2 and is_default", [tenantId, createdBy]);

        return row === undefined ? undefined : toEnvironment(row);
    };

    return {
        createEnvironment: async (tenantId, environment) =>
        {
            const [row] = await rows<EnvironmentRow>(`${INSERT} values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, $11, $11) returning *`, values(tenantId, environment));

            if (row === undefined)
            {
                throw new Error("환경을 만들지 못했어요");
            }

            return toEnvironment(row);
        },
        ensureDefaultEnvironment: async (tenantId, environment) =>
        {
            await rows(`${INSERT} select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true, $11, $11 where not exists (select 1 from os.environment where tenant_id = $2 and created_by = $10 and is_default) on conflict do nothing`, values(tenantId, environment));

            const found = await defaultOf(tenantId, environment.createdBy);

            if (found === undefined)
            {
                throw new Error("기본 환경을 세우지 못했어요");
            }

            return found;
        },
        defaultEnvironment: defaultOf,
        getEnvironment: async (tenantId, id) =>
        {
            const [row] = await rows<EnvironmentRow>("select * from os.environment where tenant_id = $1 and id = $2", [tenantId, id]);

            return row === undefined ? undefined : toEnvironment(row);
        },
        listEnvironments: async (tenantId, createdBy) =>
            (await rows<EnvironmentRow>("select * from os.environment where tenant_id = $1 and created_by = $2 order by created_at, id", [tenantId, createdBy])).map(toEnvironment),
        updateEnvironment: async (tenantId, id, patch, now) =>
        {
            const [row] = await rows<EnvironmentRow>(
                `update os.environment set
                     name = coalesce($3, name),
                     description = case when $4::boolean then $5::text else description end,
                     config = coalesce($6::jsonb, config),
                     computer = coalesce($7::jsonb, computer),
                     metadata = coalesce($8::jsonb, metadata),
                     secrets = coalesce($10::jsonb, secrets),
                     updated_at = $9
                 where tenant_id = $1 and id = $2 and archived_at is null
                 returning *`,
                [
                    tenantId,
                    id,
                    patch.name ?? null,
                    patch.description !== undefined,
                    patch.description ?? null,
                    patch.config === undefined ? null : JSON.stringify(patch.config),
                    patch.computer === undefined ? null : JSON.stringify(patch.computer),
                    patch.metadata === undefined ? null : JSON.stringify(patch.metadata),
                    now,
                    patch.sealedSecrets === undefined ? null : JSON.stringify(patch.sealedSecrets),
                ],
            );

            if (row !== undefined)
            {
                return toEnvironment(row);
            }

            const [kept] = await rows<{ id: string }>("select id from os.environment where tenant_id = $1 and id = $2", [tenantId, id]);

            return kept === undefined ? undefined : "archived";
        },
        archiveEnvironment: async (tenantId, id, now) =>
        {
            const [row] = await rows<EnvironmentRow>(
                `update os.environment set archived_at = coalesce(archived_at, $3), updated_at = case when archived_at is null then $3 else updated_at end
                 where tenant_id = $1 and id = $2 and not is_default
                 returning *`,
                [tenantId, id, now],
            );

            if (row !== undefined)
            {
                return toEnvironment(row);
            }

            const [kept] = await rows<{ id: string }>("select id from os.environment where tenant_id = $1 and id = $2", [tenantId, id]);

            return kept === undefined ? undefined : "default";
        },
        deleteEnvironment: async (tenantId, id) => transaction(async (client) =>
        {
            const found = (await client.query<{ is_default: boolean }>("select is_default from os.environment where tenant_id = $1 and id = $2 for update", [tenantId, id])).rows[0];

            if (found === undefined)
            {
                return undefined;
            }

            if (found.is_default)
            {
                return "default" as const;
            }

            const used = (await client.query<{ used: boolean }>(
                `select exists (select 1 from os.agent_instance where tenant_id = $1 and environment_id = $2)
                     or exists (select 1 from os.session where tenant_id = $1 and environment_id = $2) as used`,
                [tenantId, id],
            )).rows[0]?.used ?? true;

            if (used)
            {
                return "in_use" as const;
            }

            await client.query("delete from os.environment where tenant_id = $1 and id = $2", [tenantId, id]);

            return "deleted" as const;
        }),
        environmentSecrets: async (tenantId, id) =>
        {
            const [row] = await rows<{ secrets: StoredEnvironmentSecrets | null }>("select secrets from os.environment where tenant_id = $1 and id = $2", [tenantId, id]);

            return row === undefined ? undefined : (row.secrets ?? emptySecrets());
        },

        saveComputer: async (tenantId, computer) =>
        {
            const [row] = await rows<ComputerRow>(
                `insert into os.computer (deployment_id, tenant_id, environment_id, host, location, status, spec, booted_at, updated_at)
                 select id, tenant_id, $3, $4, $5, $6, $7, $8, $9 from os.agent_instance where tenant_id = $1 and id = $2
                 on conflict (deployment_id) do update set
                     environment_id = excluded.environment_id, host = excluded.host, location = excluded.location, status = excluded.status,
                     spec = excluded.spec, booted_at = excluded.booted_at, updated_at = excluded.updated_at
                 returning *`,
                [tenantId, computer.deploymentId, computer.environmentId, computer.host, computer.location, computer.status, JSON.stringify(computer.spec), computer.bootedAt, computer.updatedAt],
            );

            return row === undefined ? undefined : toComputer(row);
        },
        getComputer: async (tenantId, deploymentId) =>
        {
            const [row] = await rows<ComputerRow>("select * from os.computer where tenant_id = $1 and deployment_id = $2", [tenantId, deploymentId]);

            return row === undefined ? undefined : toComputer(row);
        },
    };
};
