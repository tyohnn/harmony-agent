import { randomBytes } from "node:crypto";

import {
    authorizationUrl,
    chooseRegistration,
    codeExchangeBody,
    ownsConnector,
    readCallback,
    readRegistration,
    readTokens,
    refreshBody,
    registrationRequest,
    requestedScope,
    resourceCovers,
    tokenErrorOf,
    type AppTokens,
    type CallbackFailure,
    type CallbackParams,
    type Connector,
    type ConnectorConnection,
    type ReconnectReason,
} from "@os-playground/apps";
import { Option, Schema } from "effect";

import { CLIENT_NAME, FLOW_TTL_MS, PendingFlow, pkcePair, safeReturnTo } from "./app-auth/connect";
import { openSecrets, openVault, sealJson, TokenSecrets, type Bearer, type Vault } from "./app-auth/credentials";
import { discover, type DiscoveryFailure } from "./app-auth/discovery";
import { postForm, postJson } from "./app-auth/http";
import { personOf, type KernelConfig } from "./config";
import { unseal } from "./vault";

/**
 * 개발자가 콘솔에서 제 커넥터의 MCP 서버에 OAuth 로 맺는 연결(B2, ChatGPT 의 「Reconnect」 → 「Connect MCP server」). 시작(`startConnectorConnect`) →
 * 개발자가 제 인가 서버에서 동의 → 콘솔의 콜백(`finishConnectorConnect`) → 봉인한 토큰. 이 토큰은 스캔에만 쓴다(`connectorBearer`).
 *
 * ⚠ **연결은 커넥터 주인 프로필 하나의 것이다.** 남의 커넥터와 운영 커넥터는 맺지 못하고, 다시 스캔(사람 · 하루 한 번 · 제출 전 검사)은 커넥터 주인의
 *    연결을 쓴다. 조직의 앱 금고(`app_credential`)와 섞지 않는다.
 * ⚠ **등록은 동적 등록(DCR)뿐이다.** 콜백은 콘솔의 주소(`connectorCallbackUrl`, `OS_CONSOLE_URL`)이고 시트에 보여 개발자가 제 인가 서버에 미리
 *    적을 수 있다. 같은 인가 서버 · 같은 콜백으로 받은 클라이언트 번호는 다시 쓴다.
 * ⚠ 흐름과 토큰은 `KERNEL_VAULT_KEY` 로 봉인한다. 문맥은 (커넥터, 프로필, 쓰임)이라 다른 줄의 봉인한 글을 옮겨 붙여도 풀리지 않는다.
 * ⚠ 흐름은 10분 뒤에 끝나고, state 가 다른 콜백은 흐름을 지우지 않는다(`connect.ts` 와 같다).
 */
// ⚠ 처음 쓸 때 짓는다. `connect.ts` → `connector-installs.ts` → `connectors.ts` → 이 모듈의 고리에서 모듈을 읽는 때에는 `PendingFlow` 가 아직 없다
const decodePending = (text: string) => Schema.decodeUnknownOption(Schema.fromJsonString(PendingFlow))(text);

const contextOf = (connectorId: string, publisherId: string, purpose: "tokens" | "pending"): string => `connector-connection/${connectorId}/${publisherId}/${purpose}`;

/** 콘솔이 받는 콜백 주소. 콘솔의 라우트 `GET /api/dev/connectors/[id]/oauth/callback` 과 같아야 한다 */
export const connectorCallbackUrl = (connectorId: string, env: NodeJS.ProcessEnv = process.env): string =>
    `${((env.OS_CONSOLE_URL ?? "") === "" ? "http://127.0.0.1:3830" : (env.OS_CONSOLE_URL ?? "")).replace(/\/$/, "")}/api/dev/connectors/${encodeURIComponent(connectorId)}/oauth/callback`;

/** 맺을 수 있는 커넥터와 부른 사람의 프로필. 커넥터 주인 프로필만 받는다 */
const ownedConnector = async (connectorId: string, config: KernelConfig): Promise<{ readonly connector: Connector; readonly publisherId: string } | "missing" | "forbidden"> =>
{
    // ⚠ `connectors.ts` 의 `myPublisher` 와 같다. 스캔(`connectors.ts`)이 이 모듈을 부르므로 고리를 만들지 않게 여기서 읽는다
    const person = personOf(config);
    const [publisher, connector] = await Promise.all([person === undefined ? undefined : config.store.publisherOfUser(person.userId), config.store.getConnector(connectorId)]);

    if (connector === undefined)
    {
        return "missing";
    }

    return publisher === undefined || connector.owner.kind === "platform" || !ownsConnector(connector, publisher.id) ? "forbidden" : { connector, publisherId: publisher.id };
};

/** 봉인을 빼고 다시 적을 칸 */
const fieldsOf = (connection: ConnectorConnection): Omit<ConnectorConnection, "createdAt" | "updatedAt"> =>
{
    const { createdAt: _created, updatedAt: _updated, ...rest } = connection;

    return rest;
};

export type ConnectorConnectFailure = "missing" | "forbidden" | "vault" | "no-registration" | "registration" | DiscoveryFailure;

export type ConnectorConnectStart = { readonly ok: true; readonly authorizationUrl: string } | { readonly ok: false; readonly reason: ConnectorConnectFailure };

/** 동적 등록. 같은 인가 서버 · 같은 콜백으로 받은 번호가 있으면 다시 쓴다 */
const registeredClient = async (endpoint: string, issuer: string, redirectUri: string, existing: ConnectorConnection | undefined, secrets: TokenSecrets | undefined, scope: string | undefined) =>
{
    if (existing?.issuer === issuer && existing.clientId !== undefined && secrets?.registration === "dcr" && secrets.redirectUri === redirectUri)
    {
        return { clientId: existing.clientId, ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }), auth: secrets.clientAuth };
    }

    const answer = await postJson(endpoint, registrationRequest({ clientName: CLIENT_NAME, clientUri: redirectUri, redirectUri, ...(scope === undefined ? {} : { scope }) }));
    const read = answer.status === 200 || answer.status === 201 ? readRegistration(answer.body) : undefined;

    return read?.ok === true ? read.value : undefined;
};

/**
 * 「연결하기」. 발견 → 동적 등록 → PKCE 와 state 를 지어 흐름을 봉인해 적고, 개발자의 브라우저가 갈 인가 주소를 돌려준다.
 *
 * ⚠ 맺어 둔 토큰은 새 토큰이 올 때까지 둔다. 다시 맺다 그만두어도 스캔이 멈추지 않게 한다.
 */
export const startConnectorConnect = async (connectorId: string, options: { readonly returnTo?: string }, config: KernelConfig, now: Date = new Date()): Promise<ConnectorConnectStart> =>
{
    const owned = await ownedConnector(connectorId, config);

    if (typeof owned === "string")
    {
        return { ok: false, reason: owned };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { ok: false, reason: "vault" };
    }

    const { connector, publisherId } = owned;
    const found = await discover(connector.url);

    if (!found.ok)
    {
        return found;
    }

    const { authorizationServer: server, resource } = found.value;
    const existing = await config.store.getConnectorConnection(connector.id, publisherId);
    const secrets = existing === undefined ? undefined : openSecrets(vault.keys, existing.sealed, contextOf(connector.id, publisherId, "tokens"));
    const scope = requestedScope({
        ...(found.value.challengeScope === undefined ? {} : { challenge: found.value.challengeScope }),
        ...(found.value.scopesSupported === undefined ? {} : { scopesSupported: found.value.scopesSupported }),
        ...(server.scopesSupported === undefined ? {} : { serverScopes: server.scopesSupported }),
    });
    const redirectUri = connectorCallbackUrl(connector.id);
    const registration = chooseRegistration(server, {});

    if (registration.kind !== "dcr")
    {
        return { ok: false, reason: "no-registration" };
    }

    const client = await registeredClient(registration.endpoint, server.issuer, redirectUri, existing, secrets, scope);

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
        registration: "dcr",
        tokenEndpoint: server.tokenEndpoint,
        ...(server.revocationEndpoint === undefined ? {} : { revocationEndpoint: server.revocationEndpoint }),
        returnTo: safeReturnTo(options.returnTo, "/connectors"),
        startedAt: now.toISOString(),
    };
    const pending = sealJson(vault.key, flow, contextOf(connector.id, publisherId, "pending"));
    const fields = existing === undefined ? { connectorId: connector.id, publisherId, status: "pending" as const } : fieldsOf(existing);

    await config.store.saveConnectorConnection({ ...fields, pending, now: now.toISOString() });

    return { ok: true, authorizationUrl: authorizationUrl(server, { clientId: client.clientId, redirectUri, codeChallenge: pkce.challenge, state, resource, ...(scope === undefined ? {} : { scope }) }) };
};

export type ConnectorFinishFailure = "missing" | "forbidden" | "vault" | "no-flow" | "expired-flow" | "exchange" | CallbackFailure;

export type ConnectorConnectFinish = { readonly ok: true; readonly returnTo: string } | { readonly ok: false; readonly reason: ConnectorFinishFailure; readonly returnTo: string };

/** 흐름만 지운다. 토큰이 없던 줄이면 줄째 지운다 */
const dropPending = async (connection: ConnectorConnection, config: KernelConfig, now: Date): Promise<void> =>
{
    const { pending: _pending, ...fields } = fieldsOf(connection);

    if (connection.sealed === undefined)
    {
        await config.store.deleteConnectorConnection(connection.connectorId, connection.publisherId);

        return;
    }

    await config.store.saveConnectorConnection({ ...fields, now: now.toISOString() });
};

/** 받은 토큰을 봉인해 적는다. 갱신 토큰이 오지 않았으면 지난 것을 잇는다(`readTokens` 가 채운다) */
const storeTokens = async (config: KernelConfig, key: Buffer, connection: Omit<ConnectorConnection, "createdAt" | "updatedAt">, tokens: AppTokens, rest: Omit<TokenSecrets, "accessToken" | "refreshToken">, now: Date): Promise<void> =>
{
    const secrets: TokenSecrets = { ...rest, accessToken: tokens.accessToken, ...(tokens.refreshToken === undefined ? {} : { refreshToken: tokens.refreshToken }) };
    const { reason: _reason, expiresAt: _expires, scope: _scope, pending: _pending, ...fields } = connection;

    await config.store.saveConnectorConnection({
        ...fields,
        status: "connected",
        ...(tokens.scope === undefined ? {} : { scope: tokens.scope }),
        ...(tokens.expiresAt === undefined ? {} : { expiresAt: tokens.expiresAt }),
        sealed: sealJson(key, secrets, contextOf(connection.connectorId, connection.publisherId, "tokens")),
        ...(connection.pending === undefined ? {} : { pending: connection.pending }),
        now: now.toISOString(),
    });
};

/**
 * 콜백. 부른 사람의 프로필이 커넥터 주인인지 다시 보고, state → iss → error 차례로 확인한 뒤 코드를 토큰으로 바꿔 봉인한다.
 */
export const finishConnectorConnect = async (connectorId: string, params: CallbackParams, config: KernelConfig, now: Date = new Date()): Promise<ConnectorConnectFinish> =>
{
    const fallback = "/connectors";
    const owned = await ownedConnector(connectorId, config);

    if (typeof owned === "string")
    {
        return { ok: false, reason: owned, returnTo: fallback };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { ok: false, reason: "vault", returnTo: fallback };
    }

    const connection = await config.store.getConnectorConnection(owned.connector.id, owned.publisherId);
    const text = connection?.pending === undefined ? undefined : unseal(vault.keys, connection.pending, contextOf(owned.connector.id, owned.publisherId, "pending"));
    const decoded = text === undefined ? Option.none() : decodePending(text);

    if (connection === undefined || Option.isNone(decoded))
    {
        return { ok: false, reason: "no-flow", returnTo: fallback };
    }

    const flow = decoded.value;
    const verdict = readCallback(params, { state: flow.state, issuer: flow.issuer, issParameter: flow.issParameter });

    if (!verdict.ok && verdict.reason === "state")
    {
        return { ok: false, reason: "state", returnTo: flow.returnTo };
    }

    if (now.getTime() - Date.parse(flow.startedAt) > FLOW_TTL_MS || !verdict.ok)
    {
        await dropPending(connection, config, now);

        return { ok: false, reason: verdict.ok ? "expired-flow" : verdict.reason, returnTo: flow.returnTo };
    }

    const client = { clientId: flow.clientId, ...(flow.clientSecret === undefined ? {} : { clientSecret: flow.clientSecret }), auth: flow.clientAuth };
    const answer = await postForm(flow.tokenEndpoint, codeExchangeBody({ code: verdict.value, codeVerifier: flow.codeVerifier, redirectUri: flow.redirectUri, clientId: flow.clientId, resource: flow.resource }), client);
    const tokens = answer.status === 200 ? readTokens(answer.body, now, flow.scope === undefined ? {} : { scope: flow.scope }) : undefined;

    if (tokens?.ok !== true)
    {
        await dropPending(connection, config, now);

        return { ok: false, reason: "exchange", returnTo: flow.returnTo };
    }

    const { pending: _pending, ...fields } = fieldsOf(connection);

    await storeTokens(config, vault.key, { ...fields, issuer: flow.issuer, clientId: flow.clientId, resource: flow.resource }, tokens.value, {
        tokenEndpoint: flow.tokenEndpoint,
        ...(flow.revocationEndpoint === undefined ? {} : { revocationEndpoint: flow.revocationEndpoint }),
        ...(flow.clientSecret === undefined ? {} : { clientSecret: flow.clientSecret }),
        clientAuth: flow.clientAuth,
        registration: flow.registration,
        redirectUri: flow.redirectUri,
    }, now);

    return { ok: true, returnTo: flow.returnTo };
};

/** 「연결 끊기」. 인가 서버에 철회를 알리고(닿지 않아도) 줄을 지운다 */
export const disconnectConnector = async (connectorId: string, config: KernelConfig): Promise<"disconnected" | "absent" | "forbidden" | "missing"> =>
{
    const owned = await ownedConnector(connectorId, config);

    if (typeof owned === "string")
    {
        return owned;
    }

    const connection = await config.store.getConnectorConnection(owned.connector.id, owned.publisherId);

    if (connection === undefined)
    {
        return "absent";
    }

    const vault = openVault(config);
    const secrets = vault.ok ? openSecrets(vault.keys, connection.sealed, contextOf(connection.connectorId, connection.publisherId, "tokens")) : undefined;

    if (secrets?.revocationEndpoint !== undefined && connection.clientId !== undefined)
    {
        const token = secrets.refreshToken ?? secrets.accessToken;

        await postForm(secrets.revocationEndpoint, { token, token_type_hint: secrets.refreshToken === undefined ? "access_token" : "refresh_token", client_id: connection.clientId }, {
            clientId: connection.clientId,
            ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }),
            auth: secrets.clientAuth,
        }).catch(() => undefined);
    }

    await config.store.deleteConnectorConnection(connection.connectorId, connection.publisherId);

    return "disconnected";
};

/** 콘솔에 보일 연결. 봉인한 글은 싣지 않는다 */
export interface ConnectorConnectionView
{
    readonly status: "none" | "connected" | "needs-reconnect";
    readonly reason?: ReconnectReason;
    readonly scope?: string;
    readonly expiresAt?: string;
    /** 개발자가 제 인가 서버에 적을 콜백 주소 */
    readonly redirectUri: string;
}

/** 커넥터 주인 프로필의 연결 상태. 남의 커넥터면 늘 `none` 이다(장부를 읽지 않는다) */
export const connectorConnectionView = async (connector: Connector, publisherId: string | undefined, config: KernelConfig): Promise<ConnectorConnectionView> =>
{
    const redirectUri = connectorCallbackUrl(connector.id);
    const connection = publisherId === undefined || !ownsConnector(connector, publisherId) ? undefined : await config.store.getConnectorConnection(connector.id, publisherId);

    if (connection === undefined || connection.status === "pending")
    {
        return { status: "none", redirectUri };
    }

    return {
        status: connection.status,
        ...(connection.reason === undefined ? {} : { reason: connection.reason }),
        ...(connection.scope === undefined ? {} : { scope: connection.scope }),
        ...(connection.expiresAt === undefined ? {} : { expiresAt: connection.expiresAt }),
        redirectUri,
    };
};

const markReconnect = async (connection: ConnectorConnection, reason: ReconnectReason, config: KernelConfig, now: Date): Promise<Bearer> =>
{
    await config.store.saveConnectorConnection({ ...fieldsOf(connection), status: "needs-reconnect", reason, now: now.toISOString() });

    return { kind: "reconnect", reason };
};

const stillUsable = (connection: ConnectorConnection, secrets: TokenSecrets, now: Date): Bearer =>
    connection.expiresAt === undefined || Date.parse(connection.expiresAt) > now.getTime() ? { kind: "token", token: secrets.accessToken } : { kind: "unavailable" };

const refresh = async (connection: ConnectorConnection, secrets: TokenSecrets, key: Buffer, config: KernelConfig, now: Date): Promise<Bearer> =>
{
    if (secrets.refreshToken === undefined || connection.clientId === undefined || connection.resource === undefined)
    {
        return markReconnect(connection, "expired", config, now);
    }

    const client = { clientId: connection.clientId, ...(secrets.clientSecret === undefined ? {} : { clientSecret: secrets.clientSecret }), auth: secrets.clientAuth };
    const answer = await postForm(secrets.tokenEndpoint, refreshBody({ refreshToken: secrets.refreshToken, clientId: connection.clientId, resource: connection.resource }), client);
    const tokens = answer.status === 200 ? readTokens(answer.body, now, { refreshToken: secrets.refreshToken, ...(connection.scope === undefined ? {} : { scope: connection.scope }) }) : undefined;

    if (tokens?.ok === true)
    {
        const { accessToken: _access, refreshToken: _refresh, ...rest } = secrets;

        await storeTokens(config, key, fieldsOf(connection), tokens.value, rest, now);

        return { kind: "token", token: tokens.value.accessToken };
    }

    return tokenErrorOf(answer.status, answer.body) === "temporary" ? stillUsable(connection, secrets, now) : markReconnect(connection, "revoked", config, now);
};

/** 잠그고 다시 읽어 갱신한다. 그사이 다른 쪽이 갱신했거나 「다시 연결」로 적었으면 그것을 따른다 */
const refreshLocked = async (seen: ConnectorConnection, secrets: TokenSecrets, vault: Extract<Vault, { readonly ok: true }>, config: KernelConfig, now: Date): Promise<Bearer> =>
    config.store.lockConnectorConnection(seen.connectorId, seen.publisherId, async (): Promise<Bearer> =>
    {
        const latest = await config.store.getConnectorConnection(seen.connectorId, seen.publisherId);

        if (latest?.sealed === undefined)
        {
            return { kind: "absent" };
        }

        if (latest.status === "needs-reconnect")
        {
            return { kind: "reconnect", reason: latest.reason ?? "revoked" };
        }

        if (latest.sealed === seen.sealed)
        {
            return refresh(latest, secrets, vault.key, config, now);
        }

        const renewed = openSecrets(vault.keys, latest.sealed, contextOf(latest.connectorId, latest.publisherId, "tokens"));

        return renewed === undefined ? { kind: "unavailable" } : { kind: "token", token: renewed.accessToken };
    }).catch(() => stillUsable(seen, secrets, now));

/**
 * 스캔이 실을 커넥터 주인의 접근 토큰. 맺지 않았으면 `absent`, 다시 맺어야 하면 `reconnect` 다. 끝나 가거나(1분) 서버가 거절했으면(`force`) 잠금 안에서
 * 갱신하고, 갱신이 거절되면 「다시 연결」로 적는다. 커넥터 주소가 토큰의 자원 밖으로 바뀌었으면 보내지 않는다.
 */
export const connectorBearer = async (connector: Connector, config: KernelConfig, options: { readonly force?: boolean; readonly now?: Date } = {}): Promise<Bearer> =>
{
    const now = options.now ?? new Date();

    if (connector.owner.kind !== "publisher")
    {
        return { kind: "absent" };
    }

    const connection = await config.store.getConnectorConnection(connector.id, connector.owner.publisherId);

    if (connection?.sealed === undefined)
    {
        return { kind: "absent" };
    }

    if (connection.status === "needs-reconnect")
    {
        return { kind: "reconnect", reason: connection.reason ?? "revoked" };
    }

    if (connection.resource !== undefined && !resourceCovers(connection.resource, connector.url))
    {
        return markReconnect(connection, "server-changed", config, now);
    }

    const vault = openVault(config);
    const secrets = vault.ok ? openSecrets(vault.keys, connection.sealed, contextOf(connection.connectorId, connection.publisherId, "tokens")) : undefined;

    if (!vault.ok || secrets === undefined)
    {
        return vault.ok ? markReconnect(connection, "unreadable", config, now) : { kind: "unavailable" };
    }

    const expiring = connection.expiresAt !== undefined && Date.parse(connection.expiresAt) - now.getTime() < 60_000;

    return options.force === true || expiring ? refreshLocked(connection, secrets, vault, config, now) : { kind: "token", token: secrets.accessToken };
};

/** 스캔이 서버에 거절당했다(갱신한 토큰으로도 401). 그 연결을 「다시 연결」로 적는다 */
export const rejectConnectorToken = async (connector: Connector, config: KernelConfig, now: Date = new Date()): Promise<void> =>
{
    const connection = connector.owner.kind === "publisher" ? await config.store.getConnectorConnection(connector.id, connector.owner.publisherId) : undefined;

    if (connection?.sealed !== undefined && connection.status === "connected")
    {
        await markReconnect(connection, "revoked", config, now);
    }
};
