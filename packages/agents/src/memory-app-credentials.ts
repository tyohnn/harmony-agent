import type { AppCredential } from "@os-playground/apps";

import type { LedgerState } from "./ledger";
import type { Store } from "./store";

export type AppCredentialLedger = Pick<Store, "saveAppCredential" | "getAppCredential" | "listAppCredentials" | "deleteAppCredential" | "lockAppCredential">;

/**
 * 메모리 장부의 앱 자격 증명 금고(7b-2). 열쇠는 `<테넌트>/<앱>` 이라 테넌트 하나 · 앱 하나에 한 줄이다. Postgres 의 기본 키
 * `(tenant_id, app_id)` 와 같은 규칙이다.
 *
 * ⚠ 봉인한 글은 풀지 않는다. 장부는 그 글이 무엇인지 모른다.
 * ⚠ 받지 않은 칸은 비운다. 흐름을 마친 뒤 `pending` 을 빼고 적으면 진행 중인 흐름이 지워진다.
 * ⚠ 잠금은 이 장부 안에서만 지킨다. 메모리 장부는 테스트의 것이고, 파일 장부는 한 프로세스만 쓴다고 본다(`file-store.ts`). 잠금마다 앞선 잠금이
 *    풀리기를 기다리는 사슬을 둔다.
 */
const keyOf = (tenantId: string, appId: string): string => `${tenantId}/${appId}`;

/** 열쇠마다 앞선 잠금이 풀리는 때. 마지막 잠금이 풀리면 지운다 */
const lockChain = (): AppCredentialLedger["lockAppCredential"] =>
{
    const tails = new Map<string, Promise<void>>();

    return async <T>(tenantId: string, appId: string, work: () => Promise<T>): Promise<T> =>
    {
        const key = keyOf(tenantId, appId);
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

export const memoryAppCredentials = (state: LedgerState, save: () => void): AppCredentialLedger => ({
    lockAppCredential: lockChain(),
    saveAppCredential: async (tenantId, credential) =>
    {
        const key = keyOf(tenantId, credential.appId);
        // ⚠ 값이 `undefined` 인 칸은 없는 칸으로 둔다. Postgres 장부가 null 을 없는 칸으로 돌려주는 것과 맞춘다
        const record: AppCredential = {
            tenantId,
            appId: credential.appId,
            ...(credential.kind === "token" ? { kind: "token" as const } : {}),
            status: credential.status,
            ...(credential.reason === undefined ? {} : { reason: credential.reason }),
            ...(credential.issuer === undefined ? {} : { issuer: credential.issuer }),
            ...(credential.clientId === undefined ? {} : { clientId: credential.clientId }),
            ...(credential.resource === undefined ? {} : { resource: credential.resource }),
            ...(credential.scope === undefined ? {} : { scope: credential.scope }),
            ...(credential.requiredScope === undefined ? {} : { requiredScope: credential.requiredScope }),
            ...(credential.expiresAt === undefined ? {} : { expiresAt: credential.expiresAt }),
            ...(credential.sealed === undefined ? {} : { sealed: credential.sealed }),
            ...(credential.pending === undefined ? {} : { pending: credential.pending }),
            createdAt: state.appCredentials[key]?.createdAt ?? credential.now,
            updatedAt: credential.now,
        };

        state.appCredentials[key] = record;
        save();

        return structuredClone(record);
    },
    getAppCredential: async (tenantId, appId) =>
    {
        const found = state.appCredentials[keyOf(tenantId, appId)];

        return found === undefined ? undefined : structuredClone(found);
    },
    listAppCredentials: async (tenantId) =>
        Object.values(state.appCredentials)
            .filter((row) => row.tenantId === tenantId)
            .sort((left, right) => (left.appId < right.appId ? -1 : left.appId > right.appId ? 1 : 0))
            .map((row) => structuredClone(row)),
    deleteAppCredential: async (tenantId, appId) =>
    {
        const key = keyOf(tenantId, appId);

        if (state.appCredentials[key] === undefined)
        {
            return false;
        }

        delete state.appCredentials[key];
        save();

        return true;
    },
});
