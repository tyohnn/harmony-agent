import { fromLegacyScope, validHolder, type AppCredential, type CredentialHolder, type LegacyScopeRow } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { Store } from "./store";

export type AppCredentialLedger = Pick<Store, "saveAppCredential" | "getAppCredential" | "listAppCredentials" | "deleteAppCredential" | "lockAppCredential">;

/**
 * 메모리 DB 의 앱 자격 증명 금고(7b-2). 키는 `<테넌트>/<앱>/<주인>` 이라 테넌트 하나 · 앱 하나 · 주인 하나에 한 줄이다. Postgres 의 기본 키
 * `(tenant_id, app_id, holder)` 와 같은 규칙이다.
 *
 * ⚠ 주인은 사람의 줄 하나만 받는다(2026-11-18, `validHolder`). 다른 주인을 적으려 하면 던진다. Postgres 의 `app_credential_holder_check` 와 짝이다
 *    (`supabase/migrations/20261118003000_person_only_installs_and_vault.sql`). 파일 DB 에 남은 지난 줄(조직 · 팀 · 프로젝트 · 에이전트 계정)은
 *    열 때 걷는다(`withoutOrgScoped`).
 *
 * ⚠ 봉인한 글은 풀지 않는다. DB 는 그 글이 무엇인지 모른다.
 * ⚠ 받지 않은 칸은 비운다. 흐름을 마친 뒤 `pending` 을 빼고 적으면 진행 중인 흐름이 삭제된다. 막힌 도구가 하나도 없으면 칸을 두지 않는다.
 * ⚠ 잠금은 이 DB 안에서만 지킨다. 메모리 DB 는 테스트의 것이고, 파일 DB 는 한 프로세스만 쓴다고 본다(`file-store.ts`). 잠금마다 앞선 잠금이
 *    풀리기를 기다리는 사슬을 둔다.
 */
const keyOf = (tenantId: string, appId: string, holder: CredentialHolder): string => `${tenantId}/${appId}/${holder}`;

/** 지난 줄은 지금 모양으로 읽는다. 범위를 다시 정하기(2026-11-06) 전의 「다시 연결(scope)」은 연결됨과 모자란 범위다(`fromLegacyScope`, 파일 DB 에 남은 줄) */
const withHolder = (row: LegacyScopeRow & Pick<AppCredential, "holder">): AppCredential => structuredClone(fromLegacyScope(row));

const byAppThenHolder = (left: AppCredential, right: AppCredential): number =>
{
    const app = left.appId < right.appId ? -1 : left.appId > right.appId ? 1 : 0;

    return app !== 0 ? app : left.holder < right.holder ? -1 : left.holder > right.holder ? 1 : 0;
};

/** 키마다 앞선 잠금이 풀리기를 기다리는 사슬. 마지막 잠금이 풀리면 키를 삭제한다. 커넥터의 연결(`memory-connector-connections.ts`)도 쓴다 */
export const keyedLock = (): (<T>(key: string, work: () => Promise<T>) => Promise<T>) =>
{
    const tails = new Map<string, Promise<void>>();

    return async <T>(key: string, work: () => Promise<T>): Promise<T> =>
    {
        const before = tails.get(key) ?? Promise.resolve();
        let release = (): void => undefined;
        const mine = new Promise<void>((resolve) =>
        {
            release = resolve;
        });
        const tail = before.then(() => mine);

        tails.set(key, tail);
        await before;

        try
        {
            return await work();
        }
        finally
        {
            release();

            if (tails.get(key) === tail)
            {
                tails.delete(key);
            }
        }
    };
};

const lockChain = (): AppCredentialLedger["lockAppCredential"] =>
{
    const lock = keyedLock();

    return async <T>(tenantId: string, appId: string, holder: CredentialHolder, work: () => Promise<T>): Promise<T> => lock(keyOf(tenantId, appId, holder), work);
};

export const memoryAppCredentials = (state: LedgerState, save: () => void): AppCredentialLedger => ({
    lockAppCredential: lockChain(),
    saveAppCredential: async (tenantId, credential) =>
    {
        if (!validHolder(credential.holder))
        {
            return Promise.reject(new Error(`금고의 주인은 사람의 줄이어야 해요: ${credential.holder}`));
        }

        const key = keyOf(tenantId, credential.appId, credential.holder);
        // ⚠ 값이 `undefined` 인 칸은 없는 칸으로 둔다. Postgres DB 가 null 을 없는 칸으로 돌려주는 것과 맞춘다
        const record: AppCredential = {
            tenantId,
            appId: credential.appId,
            ...(credential.kind === undefined || credential.kind === "oauth" ? {} : { kind: credential.kind }),
            holder: credential.holder,
            status: credential.status,
            ...(credential.reason === undefined ? {} : { reason: credential.reason }),
            ...(credential.issuer === undefined ? {} : { issuer: credential.issuer }),
            ...(credential.clientId === undefined ? {} : { clientId: credential.clientId }),
            ...(credential.resource === undefined ? {} : { resource: credential.resource }),
            ...(credential.scope === undefined ? {} : { scope: credential.scope }),
            ...(credential.missingScope === undefined ? {} : { missingScope: credential.missingScope }),
            ...(credential.blockedTools === undefined || credential.blockedTools.length === 0 ? {} : { blockedTools: credential.blockedTools }),
            ...(credential.expiresAt === undefined ? {} : { expiresAt: credential.expiresAt }),
            ...(credential.subject === undefined ? {} : { subject: credential.subject }),
            ...(credential.sealed === undefined ? {} : { sealed: credential.sealed }),
            ...(credential.pending === undefined ? {} : { pending: credential.pending }),
            createdAt: state.appCredentials[key]?.createdAt ?? credential.now,
            updatedAt: credential.now,
        };

        state.appCredentials[key] = record;
        save();

        return structuredClone(record);
    },
    getAppCredential: async (tenantId, appId, holder) =>
    {
        const found = state.appCredentials[keyOf(tenantId, appId, holder)];

        return found === undefined ? undefined : withHolder(found);
    },
    listAppCredentials: async (tenantId) =>
        Object.values(state.appCredentials)
            .filter((row) => row.tenantId === tenantId)
            .map(withHolder)
            .sort(byAppThenHolder),
    deleteAppCredential: async (tenantId, appId, holder) =>
    {
        const key = keyOf(tenantId, appId, holder);

        if (state.appCredentials[key] === undefined)
        {
            return false;
        }

        delete state.appCredentials[key];
        save();

        return true;
    },
});
