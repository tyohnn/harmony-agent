import { createHash, randomBytes } from "node:crypto";

import {
    authorizationUrl,
    chooseRegistration,
    clientMetadataDocument,
    codeExchangeBody,
    connectionView,
    holderPerson,
    idTokenSubject,
    oauthScopesOf,
    profileToolOf,
    protectedByTools,
    readCallback,
    readProfile,
    readRegistration,
    readTokens,
    registrationRequest,
    requestedScope,
    resourceCovers,
    scopeUnion,
    sealContext,
    stepUpScope,
    validHolder,
    withOpenId,
    type AppCredential,
    type AppManifest,
    type CallbackFailure,
    type CallbackParams,
    type ConnectionView,
    type CredentialHolder,
    type RegisteredClient,
} from "@os-playground/apps";
import { canConnectHolder } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { rosterOf } from "../access";
import { appToolList, appTools, getApp, listApps, withClient } from "../apps";
import { eachTenant, type KernelConfig, type KernelEnv } from "../config";
import { publicUrl } from "../grants";
import { unseal } from "../vault";
import { agentScopeFor } from "./agents";
import { credentialFields, openSecrets, openVault, sealJson, storeTokens, TokenSecrets } from "./credentials";
import { discover, probe, type DiscoveryFailure } from "./discovery";
import { postForm, postJson } from "./http";
import { appConnectMethods } from "../connector-installs";
import { preRegisteredClient } from "./pre-registered";
import { loggedAs } from "../failure";

/**
 * 설치한 원격 앱을 OAuth 2.1 로 잇는다(7b-2). 「연결하기」(`startAppConnect`) → 사람이 인가 서버에서 동의 → 콜백(`finishAppConnect`) →
 * 금고에 토큰. 「연결 끊기」(`disconnectApp`)는 인가 서버에 철회를 알리고 금고의 줄을 지운다.
 *
 * ⚠ **진행 중인 흐름(state · code_verifier · 적어 둔 issuer)은 봉인해 금고의 줄(`pending`)에 둔다.** 서버리스로 배포하면 콜백을 받는 함수가
 *    시작한 함수와 다를 수 있어서 프로세스의 메모리에 두지 않는다. 흐름은 10분 뒤에 끝난다.
 * ⚠ **issuer 는 발견에서 검사를 지난 메타데이터의 것을 적는다.** 콜백의 `iss` 를 그것과 견주어 다른 인가 서버가 끼어든 응답(mix-up)을 버린다.
 * ⚠ **연결은 주인(`holder`) 하나의 줄을 맺는다.** 사람의 줄은 그 사람만, 조직 공개 줄은 소유자만, 비공개 채널의 줄은 그 채널의 사람 구성원만
 *    맺고 끊는다(도메인의 `canConnectHolder`). 콜백은 주인을 모르므로 그 앱의 진행 중인 흐름 가운데 state 가 맞는 줄을 찾고, 그 줄의 주인을 다시 판정한다.
 * ⚠ 사람의 줄을 맺을 때 인가 서버가 `openid` 를 알리면 함께 청해 ID 토큰의 `sub` 를 줄에 적는다(`subject`). 채널의 증서가 구성원을 이 값으로 싣는다.
 * ⚠ **전송은 열려 있어도 도구가 `securitySchemes` 로 `oauth2` 를 적었으면 연결할 것이 있는 앱이다(ChatGPT 의 섞인 인증).** 두드림이 401 이
 *    아니면 도구 목록을 읽어 보고, `oauth2` 도구가 있으면 도전 없이 보호 자원 메타데이터의 잘 알려진 주소로 발견을 잇는다. 처음 청할 범위는
 *    도구들이 적은 범위다.
 * ⚠ 동적 등록으로 받은 클라이언트 번호는 같은 인가 서버 · 같은 콜백일 때만 다시 쓴다. 인가 서버가 바뀌면 다시 등록한다(명세 「Authorization
 *    Server Binding」). 클라이언트 번호는 인가 서버마다 따로라서다.
 */
const FLOW_TTL_MS = 10 * 60 * 1000;

export const CLIENT_NAME = "OS Playground";

const PendingFlow = Schema.Struct({
    state: Schema.String,
    codeVerifier: Schema.String,
    issuer: Schema.String,
    issParameter: Schema.Boolean,
    redirectUri: Schema.String,
    resource: Schema.String,
    scope: Schema.optionalKey(Schema.String),
    clientId: Schema.String,
    clientSecret: Schema.optionalKey(Schema.String),
    clientAuth: TokenSecrets.fields.clientAuth,
    registration: TokenSecrets.fields.registration,
    tokenEndpoint: Schema.String,
    revocationEndpoint: Schema.optionalKey(Schema.String),
    returnTo: Schema.String,
    startedAt: Schema.String,
});

type PendingFlow = typeof PendingFlow.Type;

const decodePending = Schema.decodeUnknownOption(Schema.fromJsonString(PendingFlow));

const openPending = (keys: ReadonlyArray<Buffer>, credential: AppCredential, tenantId: string): PendingFlow | undefined =>
{
    const text = credential.pending === undefined ? undefined : unseal(keys, credential.pending, sealContext(tenantId, credential.appId, "pending", credential.holder));
    const decoded = text === undefined ? Option.none() : decodePending(text);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

/** PKCE 의 code_verifier(43자)와 S256 의 code_challenge(RFC 7636 §4.1 · §4.2) */
export const pkcePair = (): { readonly verifier: string; readonly challenge: string } =>
{
    const verifier = randomBytes(32).toString("base64url");

    return { verifier, challenge: challengeOf(verifier) };
};

export const challengeOf = (verifier: string): string => createHash("sha256").update(verifier, "ascii").digest("base64url");

/** 앱의 콜백 주소. 창의 라우트 `GET /api/apps/[id]/oauth/callback` 과 같아야 한다 */
export const oauthCallbackUrl = (appId: string): string => `${publicUrl()}/api/apps/${encodeURIComponent(appId)}/oauth/callback`;

/** 우리 창의 CIMD 문서가 서는 주소. 창의 라우트 `GET /oauth/client-metadata.json` 과 같아야 한다 */
export const clientMetadataUrl = (): string => `${publicUrl()}/oauth/client-metadata.json`;

/**
 * CIMD 문서. 모든 조직이 설치한 앱마다의 콜백을 적는다. 앱마다 콜백이 따로라서다.
 *
 * ⚠ 인가 서버가 사람의 쿠키 없이 가져가므로 조직마다 시스템으로 읽는다. 콜백은 앱 번호만 담아 어느 조직이 설치했는지 드러나지 않는다.
 */
export const clientMetadata = async (env: KernelEnv) => clientMetadataDocument({
    clientId: clientMetadataUrl(),
    clientName: CLIENT_NAME,
    clientUri: publicUrl(),
    redirectUris: [...new Set((await eachTenant(env, "oauth-metadata", async (config) => (await listApps(config)).map((app) => oauthCallbackUrl(app.id)))).flat())],
});

/** 콜백 뒤에 돌아갈 곳. 이 창 안의 경로만 받는다(열린 넘겨주기를 막는다) */
export const safeReturnTo = (given: string | undefined, fallback = "/apps"): string =>
    given !== undefined && given.startsWith("/") && !given.startsWith("//") && !given.includes("\\") ? given : fallback;

export type ConnectFailure = "missing-app" | "forbidden" | "vault" | "no-registration" | "registration" | DiscoveryFailure;

/** 부른 사람이 그 주인의 줄을 맺거나 끊을 수 있는가. 주인의 모양이 틀리면 아니다 */
export const mayConnect = async (holder: string, config: KernelConfig): Promise<boolean> =>
    validHolder(holder) && canConnectHolder(config.principal, holder, await rosterOf(config));

export type ConnectStart = { readonly ok: true; readonly authorizationUrl: string } | { readonly ok: false; readonly reason: ConnectFailure };

/** 동적 등록. 같은 인가 서버 · 같은 콜백으로 받은 번호가 금고에 있으면 다시 쓴다 */
const dynamicClient = async (endpoint: string, issuer: string, redirectUri: string, existing: { readonly credential?: AppCredential; readonly secrets?: TokenSecrets }, scope: string | undefined): Promise<RegisteredClient | undefined> =>
{
    const { credential, secrets } = existing;

    if (credential?.issuer === issuer && credential.clientId !== undefined && secrets?.registration === "dcr" && secrets.redirectUri === redirectUri)
    {
        return { clientId: credential.clientId, ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }), auth: secrets.clientAuth };
    }

    const answer = await postJson(endpoint, registrationRequest({ clientName: CLIENT_NAME, clientUri: publicUrl(), redirectUri, ...(scope === undefined ? {} : { scope }) }));
    const read = answer.status === 200 || answer.status === 201 ? readRegistration(answer.body) : undefined;

    return read?.ok === true ? read.value : undefined;
};

/** 발견. 두드림이 401 이 아니어도 도구가 `oauth2` 를 적었으면 그 범위를 도전 삼아 잘 알려진 주소로 잇는다 */
const discoverFor = async (app: AppManifest, config: KernelConfig): ReturnType<typeof discover> =>
{
    const found = await discover(app.server.url);

    if (found.ok || found.reason !== "unprotected")
    {
        return found;
    }

    const tools = await appTools(app, config);

    if (!protectedByTools(tools))
    {
        return found;
    }

    const scope = oauthScopesOf(tools);

    return discover(app.server.url, scope === undefined ? {} : { scope });
};

/**
 * 「연결하기」. 발견 → 등록 → PKCE 와 state 를 지어 흐름을 금고에 적고, 사람의 브라우저가 갈 인가 주소를 돌려준다.
 *
 * ⚠ 다시 연결할 때는 지난번에 받은 범위와 서버가 더 필요하다고 한 범위를 함께 청한다(단계 올리기). 토큰은 새 토큰이 올 때까지 둔다.
 */
export const startAppConnect = async (appId: string, options: { readonly returnTo?: string; readonly holder: CredentialHolder }, config: KernelConfig, now: Date = new Date()): Promise<ConnectStart> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    const { holder } = options;

    if (!(await mayConnect(holder, config)))
    {
        return { ok: false, reason: "forbidden" };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { ok: false, reason: "vault" };
    }

    const found = await discoverFor(app, config);

    if (!found.ok)
    {
        return found;
    }

    const { authorizationServer: server, resource } = found.value;
    const credential = await config.store.getAppCredential(config.tenantId, appId, holder);
    const secrets = credential === undefined ? undefined : openSecrets(vault.keys, credential.sealed, sealContext(config.tenantId, appId, "tokens", holder));
    const sameResource = credential?.resource !== undefined && resourceCovers(credential.resource, app.server.url) && credential.issuer === server.issuer;
    const requested = requestedScope({
        ...(found.value.challengeScope === undefined ? {} : { challenge: found.value.challengeScope }),
        ...(found.value.scopesSupported === undefined ? {} : { scopesSupported: found.value.scopesSupported }),
        ...(server.scopesSupported === undefined ? {} : { serverScopes: server.scopesSupported }),
        ...(sameResource ? { previous: stepUpScope(credential) } : {}),
    });
    // ⚠ 사람의 줄은 openid 를, 조직 소유자의 줄은 앱이 받으면 에이전트 등록의 범위를 함께 청한다(`agents.ts`)
    const scope = holderPerson(holder) === undefined ? requested : withOpenId(scopeUnion(requested, await agentScopeFor(app, holder, config)), server.scopesSupported);
    const redirectUri = oauthCallbackUrl(appId);
    const registration = chooseRegistration(server, { ...(app.oauth === undefined ? {} : { preRegisteredClientId: app.oauth.clientId }), clientMetadataUrl: clientMetadataUrl() });

    if (registration.kind === "none")
    {
        return { ok: false, reason: "no-registration" };
    }

    const client = registration.kind === "dcr"
        ? await dynamicClient(registration.endpoint, server.issuer, redirectUri, { ...(credential === undefined ? {} : { credential }), ...(secrets === undefined ? {} : { secrets }) }, scope)
        : await preRegisteredClient(appId, registration.clientId, config);

    if (client === undefined)
    {
        return { ok: false, reason: "registration" };
    }

    const pkce = pkcePair();
    const state = randomBytes(24).toString("base64url");
    const flow: PendingFlow = {
        state,
        codeVerifier: pkce.verifier,
        issuer: server.issuer,
        issParameter: server.issParameter,
        redirectUri,
        resource,
        ...(scope === undefined ? {} : { scope }),
        clientId: client.clientId,
        ...(client.clientSecret === undefined ? {} : { clientSecret: client.clientSecret }),
        clientAuth: client.auth,
        registration: registration.kind,
        tokenEndpoint: server.tokenEndpoint,
        ...(server.revocationEndpoint === undefined ? {} : { revocationEndpoint: server.revocationEndpoint }),
        returnTo: safeReturnTo(options.returnTo),
        startedAt: now.toISOString(),
    };
    const pending = sealJson(vault.key, flow, sealContext(config.tenantId, appId, "pending", holder));
    const fields = credential === undefined ? { appId, holder, status: "pending" as const } : credentialFields(credential);

    await config.store.saveAppCredential(config.tenantId, { ...fields, pending, now: now.toISOString() });

    return { ok: true, authorizationUrl: authorizationUrl(server, { clientId: client.clientId, redirectUri, codeChallenge: pkce.challenge, state, resource, ...(scope === undefined ? {} : { scope }) }) };
};

export type FinishFailure = "missing-app" | "forbidden" | "vault" | "no-flow" | "expired-flow" | "exchange" | CallbackFailure;

export type ConnectFinish = { readonly ok: true; readonly returnTo: string } | { readonly ok: false; readonly reason: FinishFailure; readonly returnTo: string };

const withoutPending = (config: KernelConfig, credential: AppCredential, now: Date): Promise<AppCredential> =>
{
    const { pending: _pending, ...fields } = credentialFields(credential);

    return credential.sealed === undefined
        ? config.store.deleteAppCredential(config.tenantId, credential.appId, credential.holder).then(() => credential)
        : config.store.saveAppCredential(config.tenantId, { ...fields, now: now.toISOString() });
};

/**
 * 콜백이 이을 흐름. 그 앱의 주인마다의 진행 중인 흐름 가운데 state 가 같은 것이고, 흐름이 하나뿐이면 state 가 달라도 그것을 돌려준다(그러면
 * `readCallback` 이 state 가 어긋났다고 답하고 흐름은 지우지 않는다). 없으면 `undefined` 다.
 *
 * ⚠ 주인을 콜백 주소나 state 에 싣지 않는다. 콜백 주소는 인가 서버에 등록한 그대로여야 하고, state 에 사람의 번호를 실으면 인가 서버에 드러난다.
 */
const pendingFlowFor = async (appId: string, state: string | undefined, keys: ReadonlyArray<Buffer>, config: KernelConfig): Promise<{ readonly credential: AppCredential; readonly flow: PendingFlow } | undefined> =>
{
    const flows = (await config.store.listAppCredentials(config.tenantId))
        .filter((credential) => credential.appId === appId && credential.pending !== undefined)
        .flatMap((credential) =>
        {
            const flow = openPending(keys, credential, config.tenantId);

            return flow === undefined ? [] : [{ credential, flow }];
        });

    return flows.find((found) => state !== undefined && found.flow.state === state) ?? (flows.length === 1 ? flows[0] : undefined);
};

/**
 * 콜백. state → iss → error 차례로 확인하고(도메인의 `readCallback`), 코드를 code_verifier · resource 와 함께 토큰으로 바꿔 금고에 적는다.
 *
 * ⚠ state 가 다르면 흐름을 지우지 않는다. 다른 이가 보낸 콜백 하나로 사람이 진행 중인 흐름이 끊기지 않게 한다.
 */
export const finishAppConnect = async (appId: string, params: CallbackParams, config: KernelConfig, now: Date = new Date()): Promise<ConnectFinish> =>
{
    const fallback = "/apps";

    if ((await getApp(appId, config)) === undefined)
    {
        return { ok: false, reason: "missing-app", returnTo: fallback };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { ok: false, reason: "vault", returnTo: fallback };
    }

    const found = await pendingFlowFor(appId, params.state, vault.keys, config);

    if (found === undefined)
    {
        return { ok: false, reason: "no-flow", returnTo: fallback };
    }

    const { credential, flow } = found;

    if (!(await mayConnect(credential.holder, config)))
    {
        return { ok: false, reason: "forbidden", returnTo: flow.returnTo };
    }

    const verdict = readCallback(params, { state: flow.state, issuer: flow.issuer, issParameter: flow.issParameter });

    if (!verdict.ok && verdict.reason === "state")
    {
        return { ok: false, reason: "state", returnTo: flow.returnTo };
    }

    if (now.getTime() - Date.parse(flow.startedAt) > FLOW_TTL_MS)
    {
        await withoutPending(config, credential, now);

        return { ok: false, reason: "expired-flow", returnTo: flow.returnTo };
    }

    if (!verdict.ok)
    {
        await withoutPending(config, credential, now);

        return { ok: false, reason: verdict.reason, returnTo: flow.returnTo };
    }

    const client = { clientId: flow.clientId, ...(flow.clientSecret === undefined ? {} : { clientSecret: flow.clientSecret }), auth: flow.clientAuth };
    const answer = await postForm(flow.tokenEndpoint, codeExchangeBody({ code: verdict.value, codeVerifier: flow.codeVerifier, redirectUri: flow.redirectUri, clientId: flow.clientId, resource: flow.resource }), client);
    const tokens = answer.status === 200 ? readTokens(answer.body, now, flow.scope === undefined ? {} : { scope: flow.scope }) : undefined;

    if (tokens?.ok !== true)
    {
        await withoutPending(config, credential, now);

        return { ok: false, reason: "exchange", returnTo: flow.returnTo };
    }

    const { pending: _pending, subject: _subject, ...rest } = credential;
    const subject = holderPerson(credential.holder) === undefined || tokens.value.idToken === undefined ? undefined : idTokenSubject(tokens.value.idToken, { issuer: flow.issuer, clientId: flow.clientId, now });

    await storeTokens(config, vault.key, { ...rest, issuer: flow.issuer, clientId: flow.clientId, resource: flow.resource, ...(subject === undefined ? {} : { subject }) }, tokens.value, {
        tokenEndpoint: flow.tokenEndpoint,
        ...(flow.revocationEndpoint === undefined ? {} : { revocationEndpoint: flow.revocationEndpoint }),
        ...(flow.clientSecret === undefined ? {} : { clientSecret: flow.clientSecret }),
        clientAuth: flow.clientAuth,
        registration: flow.registration,
        redirectUri: flow.redirectUri,
    }, now);

    return { ok: true, returnTo: flow.returnTo };
};

/** 금고의 줄 하나를 철회하고 지운다. 철회가 닿지 않아도 줄은 지운다 */
const revokeAndDelete = async (credential: AppCredential, config: KernelConfig): Promise<boolean> =>
{
    const vault = openVault(config);
    const secrets = vault.ok ? openSecrets(vault.keys, credential.sealed, sealContext(config.tenantId, credential.appId, "tokens", credential.holder)) : undefined;

    if (secrets?.revocationEndpoint !== undefined && credential.clientId !== undefined)
    {
        const token = secrets.refreshToken ?? secrets.accessToken;

        await postForm(secrets.revocationEndpoint, { token, token_type_hint: secrets.refreshToken === undefined ? "access_token" : "refresh_token", client_id: credential.clientId }, {
            clientId: credential.clientId,
            ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }),
            auth: secrets.clientAuth,
        });
    }

    return config.store.deleteAppCredential(config.tenantId, credential.appId, credential.holder);
};

export type DisconnectResult = "disconnected" | "absent" | "forbidden";

/**
 * 「연결 끊기」. 그 주인의 줄 하나를 끊는다. 인가 서버가 철회 끝점(RFC 7009)을 주었으면 갱신 토큰(없으면 접근 토큰)의 철회를 알리고, 금고의 줄을
 * 지운다. 그 줄을 맺을 수 없는 사람이면 `forbidden`, 없던 줄이면 `absent` 다.
 */
export const disconnectApp = async (appId: string, holder: CredentialHolder, config: KernelConfig): Promise<DisconnectResult> =>
{
    if (!(await mayConnect(holder, config)))
    {
        return "forbidden";
    }

    const credential = await config.store.getAppCredential(config.tenantId, appId, holder);

    return credential === undefined ? "absent" : (await revokeAndDelete(credential, config)) ? "disconnected" : "absent";
};

/** 앱을 지울 때 그 앱의 모든 주인의 줄을 철회하고 지운다. 사람의 판정 없이 지운다(앱을 지우는 판정을 이미 지났다). 지운 줄의 수다 */
export const forgetAppCredentials = async (appId: string, config: KernelConfig): Promise<number> =>
{
    const rows = (await config.store.listAppCredentials(config.tenantId)).filter((credential) => credential.appId === appId);
    let removed = 0;

    for (const credential of rows)
    {
        removed += (await revokeAndDelete(credential, config)) ? 1 : 0;
    }

    return removed;
};

export interface AppConnection extends ConnectionView
{
    /** 앱 서버가 OAuth 로 지켜지는가(전송의 401 이나 도구의 `oauth2`). 지켜지지 않으면 화면이 연결하기를 세우지 않는다 */
    readonly protected: boolean;
    /** 사람이 고를 수 있는 연결 방식(7c-1). 커넥터로 설치했으면 그 커넥터의 인증에서, 사설 앱은 OAuth 하나다 */
    readonly methods: ReadonlyArray<"oauth" | "api_key">;
    /** 이 연결의 주인 */
    readonly holder: CredentialHolder;
    /** 부른 사람이 이 줄을 맺거나 끊을 수 있는가. 아니면 화면은 상태만 보인다 */
    readonly manageable: boolean;
    /** 인가 서버가 아는 이 연결의 사용자. 사람의 줄에서 OpenID Connect 로 받았을 때만 있다 */
    readonly subject?: string;
    /** 연결한 계정. 앱이 `openai/profile` 도구를 두었을 때만 있다 */
    readonly account?: { readonly id: string; readonly label: string };
}

/**
 * 연결한 계정. 그 주인의 줄의 토큰으로 `openai/profile` 이 붙은 읽기 전용 도구를 불러 읽는다. 없거나 실패하면 `undefined` 다.
 *
 * ⚠ 계정은 화면에 이름을 보이는 데만 쓴다. 토큰의 주인을 판정하는 데 쓰지 않는다. 주인은 금고의 줄이 정한다.
 */
export const connectedAccount = async (app: AppManifest, holder: CredentialHolder, config: KernelConfig): Promise<{ readonly id: string; readonly label: string } | undefined> =>
{
    const scoped: KernelConfig = { ...config, credentialHolder: holder };
    const listed = await appToolList(app, scoped);
    const tool = listed.ok ? profileToolOf(listed.value) : undefined;

    if (tool === undefined)
    {
        return undefined;
    }

    const profile = await withClient(app, scoped, async (client) => readProfile(await client.callTool({ name: tool.name, arguments: {} }))).catch(loggedAs(`앱 계정의 프로필을 읽지 못했어요(${app.id})`, undefined));

    return profile === undefined ? undefined : { id: profile.id, label: profile.label };
};

/**
 * 화면의 연결 상태. 그 주인의 줄을 보고, 줄이 없으면 앱 서버를 한 번 두드려 지켜지는 서버인지 보고, 401 이 아니면 도구들이 `oauth2` 를
 * 적었는지 본다(ChatGPT 의 섞인 인증). 연결했으면 계정 도구로 계정의 이름을 읽는다. API 키로 연결한 줄(7c-1)은 계정이 없어 묻지 않는다.
 *
 * ⚠ 서버에 닿지 않으면 지켜지지 않는 것으로 답한다. 연결하기를 눌러도 발견에서 멈추기 때문이다. 키를 받는 커넥터(7c-1)는 두드리지 않고 지켜지는 것으로 답한다.
 */
export const appConnection = async (app: AppManifest, holder: CredentialHolder, config: KernelConfig): Promise<AppConnection> =>
{
    const [credential, methods] = await Promise.all([config.store.getAppCredential(config.tenantId, app.id, holder), appConnectMethods(app.id, config)]);
    const view = connectionView(credential, app.server.url);
    const about = { holder, manageable: await mayConnect(holder, config), ...(credential?.subject === undefined || view.state === "not-connected" ? {} : { subject: credential.subject }) };

    if (view.state === "connected")
    {
        const account = credential?.kind === "token" ? undefined : await connectedAccount(app, holder, config);

        return { ...view, ...about, protected: true, methods, ...(account === undefined ? {} : { account }) };
    }

    if (view.state !== "not-connected")
    {
        return { ...view, ...about, protected: true, methods };
    }

    // ⚠ 키를 받는 커넥터는 두드리지 않고 지켜지는 것으로 본다. 서버에 닿지 않아도 사람이 키를 넣을 자리가 서야 한다
    const probed = methods.includes("api_key") ? undefined : await probe(app.server.url);

    return { ...view, ...about, protected: probed === undefined || probed.status === 401 || (probed.status !== 0 && protectedByTools(await appTools(app, config))), methods };
};
