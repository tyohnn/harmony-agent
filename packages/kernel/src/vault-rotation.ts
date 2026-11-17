import { sealContext, type AppCredential } from "@os-playground/apps";

import { credentialFields } from "./app-auth/credentials";
import type { KernelEnv } from "./config";
import { keyId, keyIdOf, seal, unseal, vaultKey } from "./vault";

/**
 * 금고의 키 교체하기(7b-2 의 남은 몫). 모든 조직의 자격 증명 줄에서 지금 키가 아닌 키로 봉인한 문자열(`sealed` · `pending`)을 풀어 지금 키로
 * 다시 봉인한다. `scripts/reseal-vault.mjs` 가 호출하고, 원격 DB 에는 사람이 실행한다.
 *
 * ⚠ **줄마다 잠그고(`lockAppCredential`) 다시 읽어 고친다.** 그사이 그 앱의 토큰 갱신이 끼어들어 새 토큰을 지난 문자열로 덮지 않게 한다.
 * ⚠ **지금 키는 `KERNEL_VAULT_KEY` 로만 받는다.** 개발용 `.sessions/vault.key` 를 만들거나 쓰지 않는다. 키를 넣지 않고 돌려 아무 키로나
 *    모든 줄을 다시 봉인하는 일을 막는다.
 * ⚠ 풀지 못하는 문자열(꾸러미에 그 키가 없음 · 문맥이 다름)은 건드리지 않고 센다. 그 줄은 앱을 쓸 때 「다시 연결(unreadable)」이 된다.
 * ⚠ 키 · 토큰 · 봉인한 문자열은 어디에도 찍지 않는다. 돌려주는 것은 줄의 수와 키 표지(키의 SHA-256 앞 8자리)뿐이다.
 */
export interface ResealReport
{
    /** 지금 키의 표지 */
    readonly keyId: string;
    /** 살핀 자격 증명 줄 */
    readonly rows: number;
    /** 지금 키로 다시 봉인한 줄 */
    readonly resealed: number;
    /** 이미 지금 키였던 줄(봉인한 문자열이 없는 줄도 센다) */
    readonly current: number;
    /** 풀지 못한 문자열이 있어 그 문자열을 그대로 둔 줄 */
    readonly unreadable: number;
}

export type ResealResult = { readonly ok: true; readonly report: ResealReport } | { readonly ok: false; readonly reason: "missing" | "invalid" };

type Field = "sealed" | "pending";

type Outcome = "current" | "resealed" | "unreadable";

/** 봉인한 문자열 하나를 지금 키로. 이미 지금 키면 그대로, 풀지 못하면 그대로 두고 그 이유를 준다 */
const resealText = (text: string, context: string, current: Buffer, keys: ReadonlyArray<Buffer>): { readonly outcome: Outcome; readonly text: string } =>
{
    if (keyIdOf(text) === keyId(current))
    {
        return { outcome: "current", text };
    }

    const plain = unseal(keys, text, context);

    return plain === undefined ? { outcome: "unreadable", text } : { outcome: "resealed", text: seal(current, plain, context) };
};

/** 줄 하나. 잠근 뒤에 다시 읽어 고치고, 그 줄의 결과를 준다 */
const resealRow = async (env: KernelEnv, row: AppCredential, current: Buffer, keys: ReadonlyArray<Buffer>, now: Date): Promise<Outcome> =>
    env.store.lockAppCredential(row.tenantId, row.appId, row.holder, async (): Promise<Outcome> =>
    {
        const latest = await env.store.getAppCredential(row.tenantId, row.appId, row.holder);

        if (latest === undefined)
        {
            return "current";
        }

        const fields: ReadonlyArray<Field> = ["sealed", "pending"];
        const results = fields.flatMap((field) =>
        {
            const text = latest[field];

            return text === undefined ? [] : [{ field, ...resealText(text, sealContext(row.tenantId, row.appId, field === "sealed" ? "tokens" : "pending", row.holder), current, keys) }];
        });

        if (results.some((result) => result.outcome === "resealed"))
        {
            const sealed = results.find((result) => result.field === "sealed")?.text;
            const pending = results.find((result) => result.field === "pending")?.text;

            await env.store.saveAppCredential(row.tenantId, {
                ...credentialFields(latest),
                ...(sealed === undefined ? {} : { sealed }),
                ...(pending === undefined ? {} : { pending }),
                now: now.toISOString(),
            });
        }

        return results.some((result) => result.outcome === "unreadable") ? "unreadable" : results.some((result) => result.outcome === "resealed") ? "resealed" : "current";
    });

/** 모든 조직의 자격 증명 줄을 지금 키로 다시 봉인한다. 키는 `KERNEL_VAULT_KEY`(지금)와 `KERNEL_VAULT_KEY_PREVIOUS`(앞선 것들)다 */
export const resealVault = async (env: KernelEnv, processEnv: NodeJS.ProcessEnv = process.env, now: Date = new Date()): Promise<ResealResult> =>
{
    // ⚠ 프로덕션처럼 읽어 개발용 키 파일로 떨어지지 않게 한다
    const key = vaultKey(env.root, { ...processEnv, NODE_ENV: "production" });

    if (!key.ok)
    {
        return key;
    }

    const keys = [key.key, ...key.previous];
    const outcomes: Array<Outcome> = [];

    for (const tenant of await env.store.listTenants())
    {
        for (const row of await env.store.listAppCredentials(tenant.id))
        {
            outcomes.push(await resealRow(env, row, key.key, keys, now));
        }
    }

    const count = (outcome: Outcome): number => outcomes.filter((found) => found === outcome).length;

    return { ok: true, report: { keyId: key.id, rows: outcomes.length, resealed: count("resealed"), current: count("current"), unreadable: count("unreadable") } };
};
