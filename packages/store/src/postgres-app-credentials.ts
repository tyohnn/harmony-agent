import type { AppCredential, CredentialStatus, ReconnectReason } from "@os-playground/apps";
import type { Store } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 앱 자격 증명 금고(7b-2). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 봉인한 글(sealed · pending)은 풀지 않고 받은 그대로 적고 돌려준다. 받지 않은 칸은 null 로 덮는다.
 * ⚠ **잠금은 트랜잭션 하나의 advisory lock 이다**(`lockAppCredential`). 열쇠는 `(테넌트, 앱)` 글의 64비트 해시이고, 함수가 여럿이어도 DB 가
 *    하나씩 들인다. 행 잠금(`for update`)을 쓰지 않는 까닭은 잠근 일이 풀의 다른 연결로 그 행을 고쳐 적기 때문이다(행을 잡으면 제 쓰기를
 *    기다리며 멈춘다). 기다림은 15초까지이고 넘으면 던진다. 줄이 아직 없어도 잠근다(처음 연결하는 흐름도 같은 열쇠다).
 */
const LOCK_TIMEOUT = "15s";

interface CredentialRow
{
    tenant_id: string;
    app_id: string;
    kind: "oauth" | "token";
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
    ...(row.kind === "token" ? { kind: "token" as const } : {}),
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

type CredentialMethods = "saveAppCredential" | "getAppCredential" | "listAppCredentials" | "deleteAppCredential" | "lockAppCredential";

export const postgresAppCredentials = ({ rows, transaction }: Database): Pick<Store, CredentialMethods> => ({
    lockAppCredential: async <T>(tenantId: string, appId: string, work: () => Promise<T>): Promise<T> =>
        transaction(async (client) =>
        {
            await client.query(`set local lock_timeout = '${LOCK_TIMEOUT}'`);
            await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`os.app_credential/${tenantId}/${appId}`]);

            return work();
        }),
    saveAppCredential: async (tenantId, credential) =>
    {
        const [row] = await rows<CredentialRow>(
            `insert into os.app_credential (tenant_id, app_id, status, reason, issuer, client_id, resource, scope, required_scope, expires_at, sealed, pending, created_at, updated_at, kind)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, $14)
             on conflict (tenant_id, app_id) do update set
                 status = excluded.status, reason = excluded.reason, issuer = excluded.issuer, client_id = excluded.client_id,
                 resource = excluded.resource, scope = excluded.scope, required_scope = excluded.required_scope, expires_at = excluded.expires_at,
                 sealed = excluded.sealed, pending = excluded.pending, updated_at = excluded.updated_at, kind = excluded.kind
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
                credential.kind ?? "oauth",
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
