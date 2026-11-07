import {
    callChain,
    credentialFits,
    freshness,
    noteShortfall,
    ORG_HOLDER,
    personHolder,
    readTokens,
    refreshBody,
    sealContext,
    shortfallAfterGrant,
    tokenErrorOf,
    type AppCredential,
    type AppManifest,
    type AppTokens,
    type CredentialHolder,
    type ReconnectReason,
} from "@os-playground/apps";
import { credentialAllowed } from "@os-playground/agents";
import { Option, Schema } from "effect";

import type { KernelConfig } from "../config";
import { seal, unseal, vaultKey } from "../vault";
import { agentBearer } from "./agent-tokens";
import { postForm } from "./http";
import { errorText } from "../failure";

/**
 * 금고의 토큰을 쓰는 자리(7b-2). 봉인한 글을 풀어 접근 토큰을 꺼내고, 끝나 가면 갱신하고, 갱신이 거절되면 「다시 연결」로 적는다.
 *
 * ⚠ **토큰은 이 파일과 `connect.ts` 밖으로 나가지 않는다.** 밖에 주는 것은 `Authorization` 머리의 값(`bearerFor`) 하나이고, 받는 쪽은
 *    커널의 MCP 클라이언트와 실물 차례의 `mcpServers` 머리뿐이다. 화면 · 모델 · 앱의 화면에는 주지 않는다.
 * ⚠ **앱 서버의 주소가 토큰의 자원 밖으로 바뀌면 토큰을 보내지 않는다.** 그 앱을 다른 서버로 다시 설치했다면 그 서버는 토큰의 주인이 아니다.
 * ⚠ **부름의 금고 줄(`config.appCredentials`, 세션이 도는 환경의 「앱 자격 증명」)에 없는 앱은 연결하지 않은 것으로 답한다.** 금고의 줄은
 *    읽지도 고치지도 않는다. 그 앱은 지켜지는 앱을 연결하지 않았을 때와 같은 길로 간다(`session-spec.ts`).
 * ⚠ **갱신은 앱 하나에 하나씩만 돈다.** 공개 클라이언트의 갱신 토큰은 쓸 때마다 바뀌어서, 두 갱신이 겹치면 늦은 쪽이 지난 토큰을 내밀어
 *    `invalid_grant` 를 받고 멀쩡한 연결을 「철회됨」으로 적는다. 그래서 갱신은 장부의 잠금(`lockAppCredential`) 안에서 한다. Postgres 는 DB 가
 *    잠가 서버리스의 함수가 여럿이어도 하나씩이고, 메모리 · 파일 장부는 프로세스 안에서 잠근다. 잠금을 기다린 쪽은 줄을 다시 읽어, 봉인한
 *    글이 그사이 바뀌었으면(다른 쪽이 갱신했으면) 그 토큰을 쓰고 갱신하지 않는다.
 * ⚠ 잠금을 얻지 못하면(DB 의 기다림 15초를 넘김) 갱신하지 않는다. 끝나지 않은 토큰은 그대로 쓰고, 끝났으면 잠시 쓸 수 없는 것으로 답한다.
 * ⚠ **부름이 실을 줄은 그 대화의 청중이 정한다**(`callHolder`). DM 은 그 사람의 줄, 비공개 채널은 그 채널의 줄이고, 그 줄이 없으면 조직 공개 줄로
 *    간다. 조직 공개 청중은 조직 공개 줄만 싣는다. 사람의 토큰은 채널의 차례에 실리지 않는다
 *    (`docs/decisions/2026-11-05-앱의-자격-증명은-청중을-따르고-에이전트는-로그인-대신-신원을-제시한다.md`).
 * ⚠ **배포가 채널 · 조직의 자리에서 부르면 그 배포의 에이전트 계정이 먼저다**(`callChain`, `agents.ts`). 소유자가 앱에 등록한 그 배포의 클라이언트로,
 *    사람 없이 우리 열쇠로 서명한 증서로 토큰을 받는다. DM 에서는 보지 않는다
 *    (`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`).
 */
const ClientAuthSchema = Schema.Literals(["none", "client_secret_basic", "client_secret_post"]);

/** 봉인한 토큰 묶음. 토큰과 함께 갱신 · 철회에 필요한 끝점과 클라이언트의 밝힘을 둔다 */
export const TokenSecrets = Schema.Struct({
    accessToken: Schema.String,
    refreshToken: Schema.optionalKey(Schema.String),
    tokenEndpoint: Schema.String,
    revocationEndpoint: Schema.optionalKey(Schema.String),
    clientSecret: Schema.optionalKey(Schema.String),
    clientAuth: ClientAuthSchema,
    /** 클라이언트 번호를 어떻게 얻었나 */
    registration: Schema.Literals(["pre-registered", "cimd", "dcr"]),
    /** 등록할 때 적은 콜백. 창의 바깥 주소가 바뀌면 동적 등록을 다시 한다 */
    redirectUri: Schema.String,
});

export type TokenSecrets = typeof TokenSecrets.Type;

/** 열린 금고. 봉인은 지금 열쇠(`key`)로 하고, 풀기는 지금 열쇠와 앞선 열쇠들(`keys`)로 한다(열쇠 돌리기) */
export type Vault = { readonly ok: true; readonly key: Buffer; readonly keys: ReadonlyArray<Buffer> } | { readonly ok: false; readonly reason: "missing" | "invalid" };

export const openVault = (config: Pick<KernelConfig, "root">): Vault =>
{
    const key = vaultKey(config.root);

    return key.ok ? { ok: true, key: key.key, keys: [key.key, ...key.previous] } : key;
};

const decodeSecrets = Schema.decodeUnknownOption(Schema.fromJsonString(TokenSecrets));

/** 사람이 붙여 넣은 API 키를 봉인한 글(7c-1, 자격 증명의 종류 `token`). 갱신 · 철회의 끝점이 없다 */
export const TokenKey = Schema.Struct({ token: Schema.String });

const decodeKey = Schema.decodeUnknownOption(Schema.fromJsonString(TokenKey));

/** 봉인한 API 키를 푼다. 맞는 열쇠가 없거나 모양이 틀리면 `undefined` 다 */
export const openKey = (keys: ReadonlyArray<Buffer>, sealed: string | undefined, context: string): string | undefined =>
{
    const text = sealed === undefined ? undefined : unseal(keys, sealed, context);
    const decoded = text === undefined ? Option.none() : decodeKey(text);

    return Option.isSome(decoded) ? decoded.value.token : undefined;
};

/** 이 부름의 주인. 세션 · 배포에 묶인 부름은 설정이 싣고, 아니면 부른 사람의 줄이다. 사람 없이 도는 길은 조직 공개 줄이다 */
export const callHolder = (config: Pick<KernelConfig, "credentialHolder" | "principal">): CredentialHolder =>
    config.credentialHolder ?? (config.principal.kind === "person" ? personHolder(config.principal.userId) : ORG_HOLDER);

/** 토큰이 든 줄인가. 흐름만 시작한 줄은 아직 아니다 */
const holdsTokens = (credential: AppCredential | undefined): credential is AppCredential & { readonly sealed: string } =>
    credential !== undefined && credential.sealed !== undefined && credential.status !== "pending";

/**
 * 이 부름이 쓸 금고의 줄. 배포가 채널 · 조직의 자리에서 부르면 그 배포의 에이전트 계정, 그다음 주인의 줄, 그다음 조직 공개 줄 가운데 토큰이 든 첫
 * 줄이다(다시 연결해야 해도 그 줄이다). 모두 없으면 `undefined` 다.
 *
 * ⚠ 앞 줄이 「다시 연결」이어도 다음 줄로 넘어가지 않는다. 사람이 연결한 자격이 조용히 조직의 자격으로 바뀌면 왜 결과가 줄었는지 알 수 없다.
 */
export const activeCredential = async (appId: string, config: KernelConfig): Promise<AppCredential | undefined> =>
{
    // ⚠ 주인의 줄만 싣는 부름(드라이브의 링크를 사람이 열 때)은 조직 공개 줄로 내려가지 않는다
    const chain = config.credentialHolderOnly === true ? [callHolder(config)] : callChain(callHolder(config), config.credentialActor);

    for (const holder of chain)
    {
        const credential = await config.store.getAppCredential(config.tenantId, appId, holder);

        if (holdsTokens(credential))
        {
            return credential;
        }
    }

    return undefined;
};

/** 봉인한 토큰 묶음을 푼다. 꾸러미에 맞는 열쇠가 없거나 문맥이 다르거나 모양이 틀리면 `undefined` 다 */
export const openSecrets = (keys: ReadonlyArray<Buffer>, sealed: string | undefined, context: string): TokenSecrets | undefined =>
{
    const text = sealed === undefined ? undefined : unseal(keys, sealed, context);
    const decoded = text === undefined ? Option.none() : decodeSecrets(text);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

export const sealJson = (key: Buffer, value: unknown, context: string): string => seal(key, JSON.stringify(value), context);

/** 자격 증명을 다시 적을 때 쓰는 칸. 장부의 줄에서 만든 때 · 고친 때 · 테넌트를 뺀 것이다 */
export const credentialFields = (credential: AppCredential): Omit<AppCredential, "tenantId" | "createdAt" | "updatedAt"> =>
{
    const { tenantId: _tenant, createdAt: _created, updatedAt: _updated, ...fields } = credential;

    return fields;
};

/**
 * 토큰을 받은 뒤 금고에 적는다. 다시 연결해야 하는 까닭은 지우고, 받은 범위가 담은 모자란 범위도 지운다.
 *
 * ⚠ 사람이 다시 인가했으면(`regranted`: 연결하기 · 권한 더 받기 · 증서) 막힌 도구를 모두 풀어 다시 불러 보게 한다. 갱신은 받은 범위가 담은 도구만 푼다.
 */
export const storeTokens = async (config: KernelConfig, key: Buffer, credential: AppCredential, tokens: AppTokens, secrets: Omit<TokenSecrets, "accessToken" | "refreshToken">, now: Date, regranted = true): Promise<AppCredential> =>
{
    const { reason: _reason, missingScope: _missing, blockedTools: _blocked, expiresAt: _expires, ...rest } = credentialFields(credential);
    const still = shortfallAfterGrant(credential, tokens.scope, regranted);
    const sealed = sealJson(key, { ...secrets, accessToken: tokens.accessToken, ...(tokens.refreshToken === undefined ? {} : { refreshToken: tokens.refreshToken }) }, sealContext(config.tenantId, credential.appId, "tokens", credential.holder));

    return config.store.saveAppCredential(config.tenantId, {
        ...rest,
        status: "connected",
        ...(tokens.scope === undefined ? {} : { scope: tokens.scope }),
        ...(tokens.expiresAt === undefined ? {} : { expiresAt: tokens.expiresAt }),
        ...still,
        sealed,
        now: now.toISOString(),
    });
};

/** 「다시 연결」로 적는다. 토큰은 지우지 않는다(사람이 다시 연결할 때 같은 인가 서버의 클라이언트 번호를 다시 쓴다) */
export const markReconnect = async (config: KernelConfig, credential: AppCredential, reason: ReconnectReason, now: Date): Promise<AppCredential> =>
    config.store.saveAppCredential(config.tenantId, {
        ...credentialFields(credential),
        status: credential.sealed === undefined ? credential.status : "needs-reconnect",
        reason,
        now: now.toISOString(),
    });

export type Bearer =
    | { readonly kind: "token"; readonly token: string }
    /** 연결한 적이 없다 */
    | { readonly kind: "absent" }
    /** 사람이 다시 연결해야 한다 */
    | { readonly kind: "reconnect"; readonly reason: ReconnectReason }
    /** 금고의 열쇠가 없거나 인가 서버에 잠시 닿지 않는다 */
    | { readonly kind: "unavailable" };

const refresh = async (config: KernelConfig, key: Buffer, credential: AppCredential, secrets: TokenSecrets, now: Date): Promise<Bearer> =>
{
    if (secrets.refreshToken === undefined || credential.clientId === undefined || credential.resource === undefined)
    {
        await markReconnect(config, credential, "expired", now);

        return { kind: "reconnect", reason: "expired" };
    }

    const answer = await postForm(secrets.tokenEndpoint, refreshBody({ refreshToken: secrets.refreshToken, clientId: credential.clientId, resource: credential.resource }), {
        clientId: credential.clientId,
        ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }),
        auth: secrets.clientAuth,
    });

    if (answer.status === 200)
    {
        const tokens = readTokens(answer.body, now, { refreshToken: secrets.refreshToken, ...(credential.scope === undefined ? {} : { scope: credential.scope }) });

        if (tokens.ok)
        {
            const { accessToken: _access, refreshToken: _refresh, ...rest } = secrets;

            await storeTokens(config, key, credential, tokens.value, rest, now, false);

            return { kind: "token", token: tokens.value.accessToken };
        }
    }

    if (tokenErrorOf(answer.status, answer.body) === "temporary")
    {
        return stillUsable(credential, secrets, now);
    }

    await markReconnect(config, credential, "revoked", now);

    return { kind: "reconnect", reason: "revoked" };
};

/** 끝나지 않은 접근 토큰이면 그대로 쓰고, 끝났으면 잠시 쓸 수 없다 */
const stillUsable = (credential: AppCredential, secrets: TokenSecrets, now: Date): Bearer =>
    credential.expiresAt === undefined || Date.parse(credential.expiresAt) > now.getTime() ? { kind: "token", token: secrets.accessToken } : { kind: "unavailable" };

/**
 * 잠그고 갱신한다. 잠근 뒤에 줄을 다시 읽어, 그사이 다른 쪽이 갱신했거나(봉인한 글이 바뀜) 다시 연결로 적었으면 그것을 따른다.
 */
const refreshLocked = async (app: AppManifest, config: KernelConfig, vault: Extract<Vault, { readonly ok: true }>, seen: AppCredential, secrets: TokenSecrets, now: Date): Promise<Bearer> =>
    config.store.lockAppCredential(config.tenantId, app.id, seen.holder, async (): Promise<Bearer> =>
    {
        const latest = await config.store.getAppCredential(config.tenantId, app.id, seen.holder);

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
            return refresh(config, vault.key, latest, secrets, now);
        }

        const renewed = openSecrets(vault.keys, latest.sealed, sealContext(config.tenantId, app.id, "tokens", latest.holder));

        return renewed === undefined ? { kind: "unavailable" } : { kind: "token", token: renewed.accessToken };
    }).catch((error: unknown) =>
    {
        console.error(`[kernel] 앱의 토큰을 갱신하지 못했어요(${app.id})`, errorText(error));

        return stillUsable(seen, secrets, now);
    });

export interface BearerOptions
{
    readonly now?: Date;
    /** 끝나기까지 이만큼보다 적게 남았으면 갱신한다. 실물 차례는 차례가 도는 동안 끝나지 않게 넉넉히 준다 */
    readonly marginMs?: number;
    /** 서버가 401 로 토큰을 거절했다. 끝나는 때와 상관없이 갱신한다 */
    readonly force?: boolean;
}

/**
 * 앱 서버에 실을 접근 토큰. 금고에 없으면 `absent`, 다시 연결해야 하면 `reconnect` 다. 끝나 가면 갱신하고, 갱신이 거절되면 「다시 연결」로
 * 적는다.
 */
export const bearerFor = async (app: AppManifest, config: KernelConfig, options: BearerOptions = {}): Promise<Bearer> =>
{
    const now = options.now ?? new Date();

    if (!credentialAllowed(config.appCredentials, app.id))
    {
        return { kind: "absent" };
    }

    const credential = await activeCredential(app.id, config);

    if (credential === undefined)
    {
        return { kind: "absent" };
    }

    if (credential.kind === "agent")
    {
        return agentBearer(app, credential, config, { now, marginMs: options.marginMs ?? 60_000, force: options.force === true });
    }

    if (!credentialFits(credential, app.server.url))
    {
        if (credential.status !== "needs-reconnect" || credential.reason !== "server-changed")
        {
            await markReconnect(config, credential, "server-changed", now);
        }

        return { kind: "reconnect", reason: "server-changed" };
    }

    if (credential.status === "needs-reconnect")
    {
        return { kind: "reconnect", reason: credential.reason ?? "revoked" };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { kind: "unavailable" };
    }

    if (credential.kind === "token")
    {
        const token = openKey(vault.keys, credential.sealed, sealContext(config.tenantId, app.id, "tokens", credential.holder));

        if (token === undefined)
        {
            await markReconnect(config, credential, "unreadable", now);

            return { kind: "reconnect", reason: "unreadable" };
        }

        // ⚠ 키는 끝나는 때가 없고 갱신하지 않는다. 서버가 거절하면(401) 사람이 새 키를 넣는다
        return { kind: "token", token };
    }

    const secrets = openSecrets(vault.keys, credential.sealed, sealContext(config.tenantId, app.id, "tokens", credential.holder));

    if (secrets === undefined)
    {
        await markReconnect(config, credential, "unreadable", now);

        return { kind: "reconnect", reason: "unreadable" };
    }

    const state = options.force === true ? "refresh" : freshness({ ...(credential.expiresAt === undefined ? {} : { expiresAt: credential.expiresAt }), ...(secrets.refreshToken === undefined ? {} : { refreshToken: secrets.refreshToken }) }, now, options.marginMs ?? 60_000);

    if (state === "fresh")
    {
        return { kind: "token", token: secrets.accessToken };
    }

    if (state === "expired")
    {
        await markReconnect(config, credential, "expired", now);

        return { kind: "reconnect", reason: "expired" };
    }

    return refreshLocked(app, config, vault, credential, secrets, now);
};

/**
 * 범위가 모자랐다(403 `insufficient_scope` · 도구 결과의 같은 도전 · 도구가 적은 범위를 받은 범위가 담지 못함). 이 부름이 실은 줄에 모자란 범위를
 * 더하고, 도구 이름을 주면 그 도구를 막는다.
 *
 * ⚠ **연결 상태와 까닭은 그대로 둔다.** 같은 연결의 다른 도구는 계속 부른다. 범위는 사람이 「권한 더 받기」로 다시 동의해야 늘어서, 여기서 인가 흐름을
 *    열지 않는다(2026-11-06 에 다시 정함).
 * ⚠ 에이전트 계정의 줄에는 적지 않는다. 그 권한은 앱이 제 화면에서 정하고 「권한 더 받기」로 넓어지지 않는다.
 */
export const noteScopeShortfall = async (app: AppManifest, config: KernelConfig, challenge: { readonly scope?: string; readonly tool?: string }, now: Date = new Date()): Promise<void> =>
{
    const credential = await activeCredential(app.id, config);

    if (credential === undefined || credential.kind === "agent")
    {
        return;
    }

    const { missingScope: _missing, blockedTools: _blocked, ...rest } = credentialFields(credential);

    await config.store.saveAppCredential(config.tenantId, { ...rest, ...noteShortfall(credential, challenge), now: now.toISOString() });
};
