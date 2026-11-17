import { freshness, readTokens, refreshBody, tokenErrorOf, type AppTokens, type ReconnectReason } from "@os-playground/apps";

import { errorText } from "../failure";
import type { Bearer, TokenSecrets } from "./credentials";
import { postForm } from "./http";

/**
 * 봉인한 OAuth 토큰 줄 하나를 쓰고 갱신하는 규칙. 조직의 앱 금고(`credentials.ts` 의 `bearerFor`)와 콘솔의 커넥터 연결(`connector-auth.ts` 의
 * `connectorBearer`)이 함께 쓴다. 줄마다 다른 것(DB 의 메서드 · 봉인 문맥 · 다시 적는 칸)은 호출하는 쪽이 `TokenLedger` 로 넘긴다.
 *
 * ⚠ **갱신은 그 줄의 잠금 안에서만 한다.** 잠근 뒤 줄을 다시 읽어, 그사이 다른 쪽이 갱신했거나(봉인한 값이 바뀜) 「다시 연결」로 적었으면 그것을 따른다.
 *    갱신 토큰은 돌려 쓰는 인가 서버가 많아 둘이 함께 갱신하면 한쪽이 거절당한다.
 * ⚠ 인가 서버가 잠시 답하지 못하면(`temporary`) 끝나지 않은 토큰을 그대로 쓰고, 거절하면(`invalid_grant` 등) 「다시 연결」로 적는다.
 * ⚠ **잠금을 얻지 못한 것(Postgres 의 `lock_timeout`, 55P03)만 「다른 쪽이 갱신하는 중」으로 보고 끝나지 않은 토큰을 쓴다.** 그 밖의 DB 오류는 남기고
 *    잠시 쓸 수 없는 것으로 답한다.
 */
export interface TokenLine
{
    readonly status: string;
    readonly reason?: ReconnectReason;
    readonly clientId?: string;
    readonly resource?: string;
    readonly scope?: string;
    readonly expiresAt?: string;
    readonly sealed?: string;
}

export interface TokenLedger<L extends TokenLine>
{
    /** 로그에 남길 줄의 이름 */
    readonly label: string;
    readonly lock: <T>(work: () => Promise<T>) => Promise<T>;
    readonly reread: () => Promise<L | undefined>;
    readonly open: (sealed: string | undefined) => TokenSecrets | undefined;
    /** 새 토큰을 봉인해 적는다. 다시 연결해야 하는 이유는 삭제한다 */
    readonly renew: (line: L, tokens: AppTokens, rest: Omit<TokenSecrets, "accessToken" | "refreshToken">) => Promise<void>;
    readonly reconnect: (line: L, reason: ReconnectReason) => Promise<void>;
}

/** 끝나지 않은 접근 토큰이면 그대로 쓰고, 끝났으면 잠시 쓸 수 없다 */
export const stillUsable = (line: TokenLine, secrets: TokenSecrets, now: Date): Bearer =>
    line.expiresAt === undefined || Date.parse(line.expiresAt) > now.getTime() ? { kind: "token", token: secrets.accessToken } : { kind: "unavailable" };

const lockTimedOut = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "55P03";

const refresh = async <L extends TokenLine>(ledger: TokenLedger<L>, line: L, secrets: TokenSecrets, now: Date): Promise<Bearer> =>
{
    if (secrets.refreshToken === undefined || line.clientId === undefined || line.resource === undefined)
    {
        await ledger.reconnect(line, "expired");

        return { kind: "reconnect", reason: "expired" };
    }

    const client = { clientId: line.clientId, ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }), auth: secrets.clientAuth };
    const answer = await postForm(secrets.tokenEndpoint, refreshBody({ refreshToken: secrets.refreshToken, clientId: line.clientId, resource: line.resource }), client);
    const tokens = answer.status === 200 ? readTokens(answer.body, now, { refreshToken: secrets.refreshToken, ...(line.scope === undefined ? {} : { scope: line.scope }) }) : undefined;

    if (tokens?.ok === true)
    {
        const { accessToken: _access, refreshToken: _refresh, ...rest } = secrets;

        await ledger.renew(line, tokens.value, rest);

        return { kind: "token", token: tokens.value.accessToken };
    }

    if (tokenErrorOf(answer.status, answer.body) === "temporary")
    {
        return stillUsable(line, secrets, now);
    }

    await ledger.reconnect(line, "revoked");

    return { kind: "reconnect", reason: "revoked" };
};

/** 잠그고 다시 읽어 갱신한다 */
export const refreshUnderLock = async <L extends TokenLine>(ledger: TokenLedger<L>, seen: L, secrets: TokenSecrets, now: Date): Promise<Bearer> =>
    ledger.lock(async (): Promise<Bearer> =>
    {
        const latest = await ledger.reread();

        if (latest === undefined || latest.sealed === undefined || latest.status === "pending")
        {
            return { kind: "absent" };
        }

        if (latest.status === "needs-reconnect")
        {
            return { kind: "reconnect", reason: latest.reason ?? "revoked" };
        }

        if (latest.sealed === seen.sealed)
        {
            return refresh(ledger, latest, secrets, now);
        }

        const renewed = ledger.open(latest.sealed);

        return renewed === undefined ? { kind: "unavailable" } : { kind: "token", token: renewed.accessToken };
    }).catch((error: unknown): Bearer =>
    {
        if (lockTimedOut(error))
        {
            return stillUsable(seen, secrets, now);
        }

        console.error(`[kernel] 토큰을 갱신하지 못했어요(${ledger.label})`, errorText(error));

        return { kind: "unavailable" };
    });

/**
 * 봉인을 푼 줄의 접근 토큰. 끝나기까지 `marginMs` 보다 적게 남았거나 서버가 거절했으면(`force`) 잠금 안에서 갱신하고, 갱신 토큰 없이 끝났으면 「다시 연결」로 적는다.
 */
export const bearerOfLine = async <L extends TokenLine>(ledger: TokenLedger<L>, line: L, secrets: TokenSecrets, now: Date, options: { readonly force?: boolean; readonly marginMs?: number } = {}): Promise<Bearer> =>
{
    const state = options.force === true ? "refresh" : freshness({ ...(line.expiresAt === undefined ? {} : { expiresAt: line.expiresAt }), ...(secrets.refreshToken === undefined ? {} : { refreshToken: secrets.refreshToken }) }, now, options.marginMs ?? 60_000);

    if (state === "fresh")
    {
        return { kind: "token", token: secrets.accessToken };
    }

    if (state === "expired")
    {
        await ledger.reconnect(line, "expired");

        return { kind: "reconnect", reason: "expired" };
    }

    return refreshUnderLock(ledger, line, secrets, now);
};
