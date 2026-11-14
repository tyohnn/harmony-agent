import { Client, InsufficientScopeError, SdkHttpError, StreamableHTTPClientTransport, type AuthProvider, type StandardSchemaV1 } from "@modelcontextprotocol/client";
import { MCP_APP_MIME, type AppManifest, type BearerChallenge } from "@os-playground/apps";

import { settleChallenge } from "./app-auth/challenge";
import { bearerFor, type Bearer } from "./app-auth/credentials";
import type { KernelConfig } from "./config";
import { guardedFetch } from "./egress";

/**
 * 커널이 설치한 앱의 MCP 서버를 호출하는 클라이언트(7b-2). 화면 프레임 읽기 · 화면이 호출한 도구 · 앱 이벤트 구독이 모두 여기를 지난다.
 *
 * ⚠ **프로토콜은 2026-07-28 을 먼저 묻고, 모르는 서버에는 2025-11-25 로 돌아간다.** `@modelcontextprotocol/client` 2.x 의
 *    `versionNegotiation: "auto"` 가 `server/discover` 로 두드리고, 새 서버면 요청마다 `_meta` 를 실어 상태 없이 호출하고, 옛 서버면
 *    `initialize` 로 붙는다(`docs/decisions/2026-11-05-원격-앱의-OAuth-와-자격-증명-금고와-MCP-2026-07-28.md`).
 * ⚠ **금고의 토큰을 `Authorization: Bearer` 로 모든 요청에 싣는다.** 401 이면 한 번 갱신해 다시 호출하고, 그래도 401 이면 「다시 연결」로 적는다.
 *    403 `insufficient_scope` 면 연결은 그대로 두고 모자란 범위를 적는다. 도구 호출의 403 은 호출한 쪽이 도구 이름과 함께 적는다(`scopeChallengeOf`).
 *    사람이 「권한 더 받기」로 동의해야 범위가 늘어나서, 여기서 인가 흐름을 열지 않는다.
 * ⚠ **호출할 때마다 붙고 끊는다.** 새 서버는 상태가 없고, 화면 프레임과 화면의 도구 호출은 드물다.
 */
export type AuthFailure = "auth-required" | "needs-reconnect" | "insufficient-scope";

export class AppAuthError extends Error
{
    readonly reason: AuthFailure;

    constructor(reason: AuthFailure)
    {
        super(reason);
        this.reason = reason;
    }
}

/** 모양을 묻지 않고 답을 그대로 받는 결과 프레임. SDK 에 없는 메서드(`events/*`)와 능력을 원래 모양대로 읽을 때 쓴다 */
export const anyResult: StandardSchemaV1<unknown, unknown> = { "~standard": { version: 1, vendor: "os-playground", validate: (value: unknown) => ({ value }) } };

export interface AppSession
{
    readonly client: Client;
    /**
     * 서버가 알린 능력을 원래 모양 그대로. 옛 서버는 `initialize` 의 답, 새 서버는 `server/discover` 의 답에서 읽는다.
     *
     * ⚠ SDK 는 능력을 읽을 때 모르는 칸(ChatGPT 방식의 `events`)을 버린다. 그래서 옛 서버는 전송의 첫 답을 엿보고, 새 서버는
     *    `server/discover` 를 한 번 더 물어 결과 프레임 없이 받는다(8b 의 우회를 두 시대에 맞춘 것이다).
     */
    readonly capabilities: () => Promise<unknown>;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 앱 금고 대신 토큰을 대 주는 자리. 콘솔의 커넥터 스캔이 개발자가 맺은 연결(`connector-auth.ts`)로 두드릴 때 쓴다. 이 길은 조직의 금고 줄을
 * 읽지도 적지도 않는다: 서버가 거절하면 `rejected` 를 호출하고, 모자란 범위는 적지 않는다.
 */
export interface BearerSource
{
    readonly bearer: (force: boolean) => Promise<Bearer>;
    readonly rejected: () => Promise<void>;
}

const vaultSource = (app: AppManifest, config: KernelConfig): BearerSource => ({
    bearer: (force) => bearerFor(app, config, force ? { force: true } : {}),
    rejected: async () => undefined,
});

/** 대 주는 자리의 토큰을 싣고, 401 이면 한 번 갱신하는 인증. 줄이 없던 앱이 401 을 받으면 연결부터 해야 한다 */
const authFor = (source: BearerSource, first: string | undefined, connected: boolean): AuthProvider =>
{
    let token = first;

    return {
        token: async () => token,
        onUnauthorized: async () =>
        {
            if (!connected)
            {
                throw new AppAuthError("auth-required");
            }

            const again = await source.bearer(true);

            if (again.kind !== "token")
            {
                throw new AppAuthError("needs-reconnect");
            }

            token = again.token;
        },
    };
};

/** SDK 가 던진 403 `insufficient_scope` 를 도전으로 옮긴다. 그 오류가 아니면 `undefined` 다. 도구 호출이 그 도구의 이름과 함께 적으려고 쓴다 */
export const scopeChallengeOf = (error: unknown): BearerChallenge | undefined =>
    error instanceof InsufficientScopeError ? { error: "insufficient_scope", ...(error.requiredScope === undefined ? {} : { scope: error.requiredScope }) } : undefined;

/** SDK 가 던진 인증의 실패를 금고에 적고 우리 이유로 옮긴다. 인증의 실패가 아니면 그대로 던진다 */
const settleAuth = async (error: unknown, app: AppManifest, config: KernelConfig, connected: boolean, source: BearerSource | undefined): Promise<never> =>
{
    if (error instanceof AppAuthError)
    {
        if (source !== undefined && error.reason === "needs-reconnect")
        {
            await source.rejected();
        }

        throw error;
    }

    if (source !== undefined)
    {
        if (scopeChallengeOf(error) !== undefined)
        {
            throw new AppAuthError("insufficient-scope");
        }

        if (error instanceof SdkHttpError && error.status === 401)
        {
            await source.rejected();

            throw new AppAuthError(connected ? "needs-reconnect" : "auth-required");
        }

        throw error;
    }

    // ⚠ 도구 결과의 도전(`mcp/www_authenticate`)과 같은 처리기를 지난다(`app-auth/challenge.ts`). 도구가 아닌 요청이라 막을 도구는 없다
    const scoped = scopeChallengeOf(error);

    if (scoped !== undefined)
    {
        throw new AppAuthError(await settleChallenge(app, config, scoped, true));
    }

    if (error instanceof SdkHttpError && error.status === 401)
    {
        throw new AppAuthError(await settleChallenge(app, config, { error: "invalid_token" }, connected));
    }

    throw error;
};

/**
 * 앱의 MCP 서버에 붙어 일을 하고 끊는다. 인증에서 막히면 `AppAuthError` 를, 닿지 않으면 SDK 의 오류를 던진다.
 *
 * ⚠ 금고가 「다시 연결」이라고 하면 서버를 호출하지 않는다. 낡은 토큰으로 호출하면 서버가 거절할 것을 안다.
 */
export const withAppClient = async <T>(app: AppManifest, config: KernelConfig, work: (session: AppSession) => Promise<T>, timeoutMs: number, given?: BearerSource): Promise<T> =>
{
    const source = given ?? vaultSource(app, config);
    const bearer = await source.bearer(false);

    if (bearer.kind === "reconnect")
    {
        throw new AppAuthError("needs-reconnect");
    }

    const connected = bearer.kind === "token" || bearer.kind === "unavailable";
    const client = new Client(
        { name: "os-playground", version: "0.1.0" },
        { capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [MCP_APP_MIME] } } }, versionNegotiation: { mode: "auto" } },
    );
    const transport = new StreamableHTTPClientTransport(new URL(app.server.url), { fetch: guardedFetch, authProvider: authFor(source, bearer.kind === "token" ? bearer.token : undefined, connected) });
    let initialized: unknown;

    transport.onmessage = (message) =>
    {
        if (initialized === undefined && "result" in message && isRecord(message.result) && "capabilities" in message.result)
        {
            initialized = message.result.capabilities;
        }
    };

    try
    {
        await client.connect(transport, { timeout: timeoutMs });
    }
    catch (error)
    {
        await client.close().catch(() => undefined);

        return settleAuth(error, app, config, connected, given);
    }

    const capabilities = async (): Promise<unknown> =>
    {
        if (client.getProtocolEra() !== "modern")
        {
            return initialized ?? client.getServerCapabilities();
        }

        const discovered = await client.request({ method: "server/discover", params: {} }, anyResult, { timeout: timeoutMs });

        return isRecord(discovered) ? discovered.capabilities : undefined;
    };

    try
    {
        return await work({ client, capabilities });
    }
    catch (error)
    {
        return await settleAuth(error, app, config, connected, given);
    }
    finally
    {
        await client.close().catch(() => undefined);
    }
};
