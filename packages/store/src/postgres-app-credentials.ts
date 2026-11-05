import type { AppCredential, CredentialStatus, ReconnectReason } from "@os-playground/apps";
import type { Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 앱 자격 증명 금고(7b-2). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 봉인한 글(sealed · pending)은 풀지 않고 받은 그대로 적고 돌려준다. 받지 않은 칸은 null 로 덮는다.
 */
interface CredentialRow
{
    tenant_id: string;
    app_id: string;
    status: CredentialStatus;
    reason: ReconnectReason | null;
    issuer: string | null;
    client_id: string | null;
    resource: string | null;
    scope: string | null;
    required_scope: string | null;
    expires_at: Date | null;
    sealed: string | null;
    pending: string | null;
    created_at: Date;
    updated_at: Date;
}

const toCredential = (row: CredentialRow): AppCredential => ({
    tenantId: row.tenant_id,
    appId: row.app_id,
    status: row.status,
    ...(row.reason === null ? {} : { reason: row.reason }),
    ...(row.issuer === null ? {} : { issuer: row.issuer }),
    ...(row.client_id === null ? {} : { clientId: row.client_id }),
    ...(row.resource === null ? {} : { resource: row.resource }),
    ...(row.scope === null ? {} : { scope: row.scope }),
    ...(row.required_scope === null ? {} : { requiredScope: row.required_scope }),
    ...(row.expires_at === null ? {} : { expiresAt: iso(row.expires_at) }),
    ...(row.sealed === null ? {} : { sealed: row.sealed }),
    ...(row.pending === null ? {} : { pending: row.pending }),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

type CredentialMethods = "saveAppCredential" | "getAppCredential" | "listAppCredentials" | "deleteAppCredential";

export const postgresAppCredentials = ({ rows }: Database): Pick<Store, CredentialMethods> => ({
    saveAppCredential: async (tenantId, credential) =>
    {
        const [row] = await rows<CredentialRow>(
            `insert into os.app_credential (tenant_id, app_id, status, reason, issuer, client_id, resource, scope, required_scope, expires_at, sealed, pending, created_at, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
             on conflict (tenant_id, app_id) do update set
                 status = excluded.status, reason = excluded.reason, issuer = excluded.issuer, client_id = excluded.client_id,
                 resource = excluded.resource, scope = excluded.scope, required_scope = excluded.required_scope, expires_at = excluded.expires_at,
                 sealed = excluded.sealed, pending = excluded.pending, updated_at = excluded.updated_at
             returning *`,
            [
                tenantId,
                credential.appId,
                credential.status,
                credential.reason ?? null,
                credential.issuer ?? null,
                credential.clientId ?? null,
                credential.resource ?? null,
                credential.scope ?? null,
                credential.requiredScope ?? null,
                credential.expiresAt ?? null,
                credential.sealed ?? null,
                credential.pending ?? null,
                credential.now,
            ],
        );

        if (row === undefined)
        {
            throw new Error("자격 증명을 적지 못했어요.");
        }

        return toCredential(row);
    },
    getAppCredential: async (tenantId, appId) =>
    {
        const [row] = await rows<CredentialRow>("select * from os.app_credential where tenant_id = $1 and app_id = $2", [tenantId, appId]);

        return row === undefined ? undefined : toCredential(row);
    },
    // ⚠ 앱 번호는 소문자 · 숫자 · 하이픈이지만, 메모리 장부와 같은 차례가 되게 바이트 차례(C)로 줄을 세운다
    listAppCredentials: async (tenantId) =>
        (await rows<CredentialRow>("select * from os.app_credential where tenant_id = $1 order by app_id collate \"C\"", [tenantId])).map(toCredential),
    deleteAppCredential: async (tenantId, appId) =>
        (await rows<{ app_id: string }>("delete from os.app_credential where tenant_id = $1 and app_id = $2 returning app_id", [tenantId, appId])).length > 0,
});
