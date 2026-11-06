import type { AppCredential, BlockedTool, CredentialHolder, CredentialStatus, ReconnectReason } from "@os-playground/apps";
import type { Store } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres 장부의 앱 자격 증명 금고(7b-2). `postgres-store.ts` 가 같은 풀을 넘겨 이 메서드들을 장부에 펼친다.
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. RLS 는 모두 거절이라 누가 무엇을 보는지는 여기서 정한다.
 * ⚠ 봉인한 글(sealed · pending)은 풀지 않고 받은 그대로 적고 돌려준다. 받지 않은 칸은 null 로 덮는다.
 * ⚠ **잠금은 트랜잭션 하나의 advisory lock 이다**(`lockAppCredential`). 열쇠는 `(테넌트, 앱, 주인)` 글의 64비트 해시이고, 함수가 여럿이어도 DB 가
 *    하나씩 들인다. 행 잠금(`for update`)을 쓰지 않는 까닭은 잠근 일이 풀의 다른 연결로 그 행을 고쳐 적기 때문이다(행을 잡으면 제 쓰기를
 *    기다리며 멈춘다). 기다림은 15초까지이고 넘으면 던진다. 줄이 아직 없어도 잠근다(처음 연결하는 흐름도 같은 열쇠다).
 * ⚠ 막힌 도구(`blocked_tools`)는 jsonb 배열이다. 읽을 때 모양을 확인하고, 틀리거나 비었으면 칸을 두지 않는다.
 */
const LOCK_TIMEOUT = "15s";

interface CredentialRow
{
    tenant_id: string;
    app_id: string;
    holder: CredentialHolder;
    kind: "oauth" | "token" | "agent";
    status: CredentialStatus;
    reason: ReconnectReason | null;
    issuer: string | null;
    client_id: string | null;
    resource: string | null;
    scope: string | null;
    required_scope: string | null;
    missing_scope: string | null;
    blocked_tools: unknown;
    expires_at: Date | null;
    subject: string | null;
    sealed: string | null;
    pending: string | null;
    created_at: Date;
    updated_at: Date;
}

const BlockedTools = Schema.Array(Schema.Struct({ tool: Schema.String, scope: Schema.optionalKey(Schema.String) }));

const decodeBlocked = Schema.decodeUnknownOption(BlockedTools);

const blockedOf = (value: unknown): ReadonlyArray<BlockedTool> =>
{
    const decoded = decodeBlocked(value);

    return Option.isSome(decoded) ? decoded.value : [];
};

const toCredential = (row: CredentialRow): AppCredential =>
{
    const blocked = blockedOf(row.blocked_tools);

    return {
        tenantId: row.tenant_id,
        appId: row.app_id,
        holder: row.holder,
        ...(row.kind === "oauth" ? {} : { kind: row.kind }),
        status: row.status,
        ...(row.reason === null ? {} : { reason: row.reason }),
        ...(row.issuer === null ? {} : { issuer: row.issuer }),
        ...(row.client_id === null ? {} : { clientId: row.client_id }),
        ...(row.resource === null ? {} : { resource: row.resource }),
        ...(row.scope === null ? {} : { scope: row.scope }),
        ...(row.required_scope === null ? {} : { requiredScope: row.required_scope }),
        ...(row.missing_scope === null ? {} : { missingScope: row.missing_scope }),
        ...(blocked.length === 0 ? {} : { blockedTools: blocked }),
        ...(row.expires_at === null ? {} : { expiresAt: iso(row.expires_at) }),
        ...(row.subject === null ? {} : { subject: row.subject }),
        ...(row.sealed === null ? {} : { sealed: row.sealed }),
        ...(row.pending === null ? {} : { pending: row.pending }),
        createdAt: iso(row.created_at),
        updatedAt: iso(row.updated_at),
    };
};

/** 잠금의 열쇠. 조직 공개 줄은 주인을 싣기 전의 글 그대로라, 옛 서버와 새 서버가 함께 도는 동안에도 같은 잠금을 쓴다 */
const lockKey = (tenantId: string, appId: string, holder: CredentialHolder): string =>
    holder === "org" ? `os.app_credential/${tenantId}/${appId}` : `os.app_credential/${tenantId}/${appId}/${holder}`;

type CredentialMethods = "saveAppCredential" | "getAppCredential" | "listAppCredentials" | "deleteAppCredential" | "lockAppCredential";

export const postgresAppCredentials = ({ rows, transaction }: Database): Pick<Store, CredentialMethods> => ({
    lockAppCredential: async <T>(tenantId: string, appId: string, holder: CredentialHolder, work: () => Promise<T>): Promise<T> =>
        transaction(async (client) =>
        {
            await client.query(`set local lock_timeout = '${LOCK_TIMEOUT}'`);
            await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey(tenantId, appId, holder)]);

            return work();
        }),
    saveAppCredential: async (tenantId, credential) =>
    {
        const [row] = await rows<CredentialRow>(
            `insert into os.app_credential (tenant_id, app_id, holder, status, reason, issuer, client_id, resource, scope, required_scope, expires_at, subject, sealed, pending, created_at, updated_at, kind, missing_scope, blocked_tools)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $15, $16, $17, $18)
             on conflict (tenant_id, app_id, holder) do update set
                 status = excluded.status, reason = excluded.reason, issuer = excluded.issuer, client_id = excluded.client_id,
                 resource = excluded.resource, scope = excluded.scope, required_scope = excluded.required_scope, expires_at = excluded.expires_at,
                 subject = excluded.subject, sealed = excluded.sealed, pending = excluded.pending, updated_at = excluded.updated_at, kind = excluded.kind,
                 missing_scope = excluded.missing_scope, blocked_tools = excluded.blocked_tools
             returning *`,
            [
                tenantId,
                credential.appId,
                credential.holder,
                credential.status,
                credential.reason ?? null,
                credential.issuer ?? null,
                credential.clientId ?? null,
                credential.resource ?? null,
                credential.scope ?? null,
                credential.requiredScope ?? null,
                credential.expiresAt ?? null,
                credential.subject ?? null,
                credential.sealed ?? null,
                credential.pending ?? null,
                credential.now,
                credential.kind ?? "oauth",
                credential.missingScope ?? null,
                JSON.stringify(credential.blockedTools ?? []),
            ],
        );

        if (row === undefined)
        {
            throw new Error("자격 증명을 적지 못했어요.");
        }

        return toCredential(row);
    },
    getAppCredential: async (tenantId, appId, holder) =>
    {
        const [row] = await rows<CredentialRow>("select * from os.app_credential where tenant_id = $1 and app_id = $2 and holder = $3", [tenantId, appId, holder]);

        return row === undefined ? undefined : toCredential(row);
    },
    // ⚠ 앱 번호는 소문자 · 숫자 · 하이픈이지만, 메모리 장부와 같은 차례가 되게 바이트 차례(C)로 줄을 세운다
    listAppCredentials: async (tenantId) =>
        (await rows<CredentialRow>("select * from os.app_credential where tenant_id = $1 order by app_id collate \"C\", holder collate \"C\"", [tenantId])).map(toCredential),
    deleteAppCredential: async (tenantId, appId, holder) =>
        (await rows<{ app_id: string }>("delete from os.app_credential where tenant_id = $1 and app_id = $2 and holder = $3 returning app_id", [tenantId, appId, holder])).length > 0,
});
