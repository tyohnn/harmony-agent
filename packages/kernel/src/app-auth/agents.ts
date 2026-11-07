import { randomUUID } from "node:crypto";

import {
    acceptsAgentClients,
    agentHolder,
    agentRegistrationRequest,
    clientAssertionClaims,
    clientCredentialsBody,
    connectionView,
    coversScope,
    credentialFits,
    holderAgent,
    personHolder,
    readAgentRegistration,
    readTokens,
    sealContext,
    tokenErrorOf,
    type AppCredential,
    type AppManifest,
    type CredentialHolder,
} from "@os-playground/apps";
import { canRegisterAgent } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { rosterOf } from "../access";
import { getApp } from "../apps";
import { assertionKeys, signJwt } from "../assertion-keys";
import type { KernelConfig } from "../config";
import { publicUrl } from "../grants";
import { unseal } from "../vault";
import { bearerFor, credentialFields, markReconnect, openVault, sealJson, type Bearer } from "./credentials";
import { discover } from "./discovery";
import { call, postForm, postJson } from "./http";
import { errorText } from "../failure";

/**
 * 배포의 에이전트 계정(`docs/decisions/2026-11-06-에이전트는-소유자가-앱에-등록한-제-계정으로-들어간다.md`). 규칙은 도메인의 `agent-client.ts` 가 정하고,
 * 여기서는 등록 끝점 · 토큰 끝점 · 관리 주소를 부르고 금고에 봉인한다.
 *
 * ⚠ **등록은 조직 소유자가 「내 연결」로 맺은 자기 줄의 토큰으로 한다.** 그 토큰이 매니페스트의 `agents.scope` 를 담아야 하고, 담지 않았으면 다시 연결하라고
 *    답한다(연결할 때 소유자에게는 그 범위를 함께 청한다, `agentScopeFor`). 조직 공개 줄의 토큰으로는 등록하지 않는다.
 * ⚠ **봉인하는 비밀은 등록의 관리 토큰과 마지막으로 받은 접근 토큰뿐이다.** 서명 열쇠는 금고가 아니라 `assertion-keys.ts` 에 있고, 앱은 공개 열쇠 주소만 받는다.
 * ⚠ 토큰은 갱신하지 않는다. 끝나 가면(또는 서버가 401 로 거절하면) 그 줄의 잠금 안에서 다시 서명해 받는다. 서버 여럿이 함께 받지 않는다.
 * ⚠ 앱이 클라이언트를 거절하면(`invalid_client` 등) 그 줄은 「다시 등록」(`needs-reconnect` · `revoked`)이 되고, 그 차례는 아래 줄(채널 · 조직)로 내려가지
 *    않는다. 에이전트의 권한이 조용히 다른 자격으로 바뀌면 왜 결과가 달라졌는지 알 수 없다.
 */
export const AgentSecrets = Schema.Struct({
    tokenEndpoint: Schema.String,
    registrationAccessToken: Schema.optionalKey(Schema.String),
    registrationClientUri: Schema.optionalKey(Schema.String),
    accessToken: Schema.optionalKey(Schema.String),
});

export type AgentSecrets = typeof AgentSecrets.Type;

const decodeSecrets = Schema.decodeUnknownOption(Schema.fromJsonString(AgentSecrets));

const openAgentSecrets = (keys: ReadonlyArray<Buffer>, credential: AppCredential, tenantId: string): AgentSecrets | undefined =>
{
    const text = credential.sealed === undefined ? undefined : unseal(keys, credential.sealed, sealContext(tenantId, credential.appId, "tokens", credential.holder));
    const decoded = text === undefined ? Option.none() : decodeSecrets(text);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

/** 앱이 받아 갈 우리 창의 공개 열쇠 주소. 창의 `/oauth/jwks.json` 이다 */
export const agentJwksUrl = (): string => `${publicUrl()}/oauth/jwks.json`;

const ownerOf = async (config: KernelConfig): Promise<string | undefined> =>
    config.principal.kind === "person" && canRegisterAgent(config.principal, await rosterOf(config)) ? config.principal.userId : undefined;

/**
 * 사람이 자기 줄을 맺을 때 더 청할 범위. 그 사람이 조직 소유자이고 앱이 에이전트의 계정을 받으면 등록을 허락하는 범위다. 아니면 `undefined` 다.
 */
export const agentScopeFor = async (app: AppManifest, holder: CredentialHolder, config: KernelConfig): Promise<string | undefined> =>
{
    const owner = app.agents === undefined ? undefined : await ownerOf(config);

    return owner !== undefined && holder === personHolder(owner) ? app.agents?.scope : undefined;
};

export type AgentRegisterFailure =
    | "missing-app"
    | "unsupported"
    | "forbidden"
    | "missing-deployment"
    | "not-connected"
    | "scope"
    | "vault"
    | "keys"
    | "discovery"
    | "no-registration"
    | "registration";

export type AgentRegisterResult = { readonly ok: true } | { readonly ok: false; readonly reason: AgentRegisterFailure };

/** 앱의 등록을 지운다(RFC 7592). 관리 토큰이 없거나 앱에 닿지 않아도 우리 쪽 줄은 지운다. 앱이 지웠다고 답했는지를 돌려준다 */
const dropRegistration = async (credential: AppCredential, config: KernelConfig): Promise<boolean> =>
{
    const vault = openVault(config);
    const secrets = vault.ok ? openAgentSecrets(vault.keys, credential, config.tenantId) : undefined;
    const answer = secrets?.registrationClientUri === undefined || secrets.registrationAccessToken === undefined
        ? undefined
        : await call(secrets.registrationClientUri, { method: "DELETE", headers: { authorization: `Bearer ${secrets.registrationAccessToken}` }, redirect: "error" });

    await config.store.deleteAppCredential(config.tenantId, credential.appId, credential.holder);

    return answer !== undefined && (answer.status === 204 || answer.status === 200 || answer.status === 404);
};

/**
 * 배포를 앱에 에이전트로 등록한다. 소유자의 토큰을 처음 접근 토큰으로 싣고, 이름과 공개 열쇠 주소를 건넨다. 이미 등록이 서 있으면 다시 하지 않고,
 * 앱이 등록을 지워 「다시 등록」이 된 줄이면 지난 등록을 지우고 새로 한다.
 */
export const registerAgent = async (appId: string, deploymentId: string, config: KernelConfig, now: Date = new Date()): Promise<AgentRegisterResult> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    if (app.agents === undefined)
    {
        return { ok: false, reason: "unsupported" };
    }

    const owner = await ownerOf(config);

    if (owner === undefined)
    {
        return { ok: false, reason: "forbidden" };
    }

    const deployment = await config.store.getInstance(config.tenantId, deploymentId);

    if (deployment === undefined || deployment.status === "archived")
    {
        return { ok: false, reason: "missing-deployment" };
    }

    const holder = agentHolder(deploymentId);
    const existing = await config.store.getAppCredential(config.tenantId, appId, holder);

    if (existing?.status === "connected" && credentialFits(existing, app.server.url))
    {
        return { ok: true };
    }

    const own = await config.store.getAppCredential(config.tenantId, appId, personHolder(owner));

    if (connectionView(own, app.server.url).state !== "connected")
    {
        return { ok: false, reason: "not-connected" };
    }

    if (!coversScope(own?.scope, app.agents.scope))
    {
        return { ok: false, reason: "scope" };
    }

    const vault = openVault(config);

    if (!vault.ok)
    {
        return { ok: false, reason: "vault" };
    }

    if (!assertionKeys(config.root).ok)
    {
        return { ok: false, reason: "keys" };
    }

    const found = await discover(app.server.url);

    if (!found.ok)
    {
        return { ok: false, reason: "discovery" };
    }

    const { authorizationServer: server, resource } = found.value;

    if (!acceptsAgentClients(server) || server.registrationEndpoint === undefined)
    {
        return { ok: false, reason: "no-registration" };
    }

    const bearer = await bearerFor(app, { ...config, credentialHolder: personHolder(owner), appCredentials: undefined }, { now });

    if (bearer.kind !== "token")
    {
        return { ok: false, reason: bearer.kind === "reconnect" ? "not-connected" : "registration" };
    }

    if (existing !== undefined)
    {
        await dropRegistration(existing, config);
    }

    const answer = await postJson(server.registrationEndpoint, agentRegistrationRequest({ clientName: deployment.name, jwksUri: agentJwksUrl() }), { authorization: `Bearer ${bearer.token}` });
    const registered = answer.status === 201 || answer.status === 200 ? readAgentRegistration(answer.body) : undefined;

    if (registered?.ok !== true)
    {
        console.error(`[kernel] 앱이 에이전트의 등록을 받지 않았어요(${appId}, ${answer.status})`);

        return { ok: false, reason: "registration" };
    }

    const { clientId, ...management } = registered.value;
    const sealed = sealJson(vault.key, { tokenEndpoint: server.tokenEndpoint, ...management } satisfies AgentSecrets, sealContext(config.tenantId, appId, "tokens", holder));

    await config.store.saveAppCredential(config.tenantId, { appId, holder, kind: "agent", status: "connected", issuer: server.issuer, clientId, resource, sealed, now: now.toISOString() });

    return { ok: true };
};

export type AgentUnregisterResult = "removed" | "absent" | "forbidden";

/** 배포의 등록을 거둔다. 앱의 등록을 지우고(RFC 7592) 금고의 줄을 지운다. 조직 소유자만이다 */
export const unregisterAgent = async (appId: string, deploymentId: string, config: KernelConfig): Promise<AgentUnregisterResult> =>
{
    if ((await ownerOf(config)) === undefined)
    {
        return "forbidden";
    }

    const credential = await config.store.getAppCredential(config.tenantId, appId, agentHolder(deploymentId));

    if (credential === undefined || credential.kind !== "agent")
    {
        return "absent";
    }

    await dropRegistration(credential, config);

    return "removed";
};

/**
 * 에이전트 계정을 모두 거둔다. 배포를 보관할 때(`deploymentId`) 그 배포의 모든 앱의 등록을, 앱을 지울 때(`appId`) 그 앱의 모든 배포의 등록을 지운다.
 * 사람의 판정 없이 지운다(보관 · 지우기의 판정을 이미 지났다). 지운 줄의 수다.
 */
export const forgetAgentAccounts = async (target: { readonly deploymentId: string } | { readonly appId: string }, config: KernelConfig): Promise<number> =>
{
    const rows = (await config.store.listAppCredentials(config.tenantId)).filter((credential) =>
        credential.kind === "agent" && ("appId" in target ? credential.appId === target.appId : holderAgent(credential.holder) === target.deploymentId));

    for (const credential of rows)
    {
        await dropRegistration(credential, config);
    }

    return rows.length;
};

/** 앱이 클라이언트를 거절했다. 「다시 등록」으로 적는다 */
const rejected = async (config: KernelConfig, credential: AppCredential, now: Date): Promise<Bearer> =>
{
    await markReconnect(config, credential, "revoked", now);

    return { kind: "reconnect", reason: "revoked" };
};

/** 우리 열쇠로 서명한 증서를 토큰 끝점에 내밀어 토큰을 받고 봉인한다 */
const issueToken = async (config: KernelConfig, key: Buffer, credential: AppCredential, secrets: AgentSecrets, now: Date): Promise<Bearer> =>
{
    const keys = assertionKeys(config.root);

    if (!keys.ok || credential.clientId === undefined || credential.issuer === undefined || credential.resource === undefined)
    {
        return { kind: "unavailable" };
    }

    const assertion = signJwt(keys, clientAssertionClaims({ clientId: credential.clientId, issuer: credential.issuer, now, jti: randomUUID() }));
    const answer = await postForm(secrets.tokenEndpoint, clientCredentialsBody({ assertion, resource: credential.resource }), { clientId: credential.clientId, auth: "none" });
    const tokens = answer.status === 200 ? readTokens(answer.body, now) : undefined;

    if (tokens?.ok === true)
    {
        const { scope: _scope, expiresAt: _expires, ...fields } = credentialFields(credential);
        const sealed = sealJson(key, { ...secrets, accessToken: tokens.value.accessToken } satisfies AgentSecrets, sealContext(config.tenantId, credential.appId, "tokens", credential.holder));

        await config.store.saveAppCredential(config.tenantId, {
            ...fields,
            status: "connected",
            ...(tokens.value.scope === undefined ? {} : { scope: tokens.value.scope }),
            ...(tokens.value.expiresAt === undefined ? {} : { expiresAt: tokens.value.expiresAt }),
            sealed,
            now: now.toISOString(),
        });

        return { kind: "token", token: tokens.value.accessToken };
    }

    if (tokenErrorOf(answer.status, answer.body) === "temporary")
    {
        const usable = secrets.accessToken !== undefined && credential.expiresAt !== undefined && Date.parse(credential.expiresAt) > now.getTime();

        return usable && secrets.accessToken !== undefined ? { kind: "token", token: secrets.accessToken } : { kind: "unavailable" };
    }

    console.error(`[kernel] 앱이 에이전트의 증서를 받지 않았어요(${credential.appId}, ${answer.status})`);

    return rejected(config, credential, now);
};

/**
 * 에이전트 계정의 토큰. 받아 둔 토큰이 끝나기까지 넉넉하면 그것을, 아니면 그 줄의 잠금 안에서 다시 서명해 받는다. 앱 서버의 주소가 등록한 자원 밖으로
 * 바뀌었으면 보내지 않는다.
 */
export const agentBearer = async (app: AppManifest, seen: AppCredential, config: KernelConfig, options: { readonly now: Date; readonly marginMs: number; readonly force: boolean }): Promise<Bearer> =>
{
    const vault = openVault(config);

    if (!vault.ok)
    {
        return { kind: "unavailable" };
    }

    return config.store.lockAppCredential(config.tenantId, app.id, seen.holder, async (): Promise<Bearer> =>
    {
        const credential = await config.store.getAppCredential(config.tenantId, app.id, seen.holder);

        if (credential === undefined || credential.sealed === undefined || credential.status === "pending")
        {
            return { kind: "absent" };
        }

        if (credential.status === "needs-reconnect")
        {
            return { kind: "reconnect", reason: credential.reason ?? "revoked" };
        }

        if (!credentialFits(credential, app.server.url))
        {
            await markReconnect(config, credential, "server-changed", options.now);

            return { kind: "reconnect", reason: "server-changed" };
        }

        const secrets = openAgentSecrets(vault.keys, credential, config.tenantId);

        if (secrets === undefined)
        {
            await markReconnect(config, credential, "unreadable", options.now);

            return { kind: "reconnect", reason: "unreadable" };
        }

        // 다른 쪽이 잠금을 기다리는 동안 이미 새로 받았으면(봉인한 글이 바뀜) 그 토큰을 쓴다
        const renewed = options.force && credential.sealed !== seen.sealed;
        const fresh = credential.expiresAt === undefined || Date.parse(credential.expiresAt) - options.now.getTime() > options.marginMs;

        if (secrets.accessToken !== undefined && (renewed || (!options.force && fresh)))
        {
            return { kind: "token", token: secrets.accessToken };
        }

        return issueToken(config, vault.key, credential, secrets, options.now);
    }).catch((error: unknown) =>
    {
        console.error(`[kernel] 에이전트의 토큰을 받지 못했어요(${app.id})`, errorText(error));

        return { kind: "unavailable" };
    });
};

export type AgentCheck = { readonly ok: true; readonly scope: string } | { readonly ok: false; readonly reason: "forbidden" | "missing-app" | "absent" | "reconnect" | "unavailable" };

/**
 * 「권한 확인」. 소유자가 앱에서 에이전트의 권한을 바꾼 뒤 누른다. 받아 둔 토큰을 버리고 다시 서명해 받아, 앱이 지금 그 배포에게 준 범위를 돌려준다.
 */
export const checkAgentAccount = async (appId: string, deploymentId: string, config: KernelConfig, now: Date = new Date()): Promise<AgentCheck> =>
{
    if ((await ownerOf(config)) === undefined)
    {
        return { ok: false, reason: "forbidden" };
    }

    const app = await getApp(appId, config);
    const credential = app === undefined ? undefined : await config.store.getAppCredential(config.tenantId, appId, agentHolder(deploymentId));

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    if (credential === undefined || credential.kind !== "agent")
    {
        return { ok: false, reason: "absent" };
    }

    const bearer = await agentBearer(app, credential, config, { now, marginMs: 0, force: true });
    const latest = await config.store.getAppCredential(config.tenantId, appId, agentHolder(deploymentId));

    return bearer.kind === "token" ? { ok: true, scope: latest?.scope ?? "" } : { ok: false, reason: bearer.kind === "reconnect" ? "reconnect" : bearer.kind === "absent" ? "absent" : "unavailable" };
};

/** 「내 연결」의 앱 줄 아래 설 배포 하나의 등록 */
export interface AgentAccount
{
    readonly deploymentId: string;
    readonly name: string;
    readonly state: "registered" | "not-registered" | "needs-reregister";
    /** 앱이 이 배포에게 준 범위. 마지막으로 받은 토큰의 것이다 */
    readonly scope?: string;
}

export interface AgentAccounts
{
    /** 앱에서 에이전트의 권한을 정하는 화면 */
    readonly manageUrl?: string;
    /** 소유자의 줄이 연결됐고 등록 범위를 담았는가. 아니면 화면은 다시 연결하라고 알린다 */
    readonly ready: boolean;
    readonly agents: ReadonlyArray<AgentAccount>;
}

/**
 * 「내 연결」이 보일 그 앱의 에이전트 계정. 조직 소유자에게만, 에이전트의 계정을 받는 앱에만 있다. 보관하지 않은 배포마다 등록의 상태를 싣는다.
 */
export const agentAccounts = async (app: AppManifest, config: KernelConfig): Promise<AgentAccounts | undefined> =>
{
    const owner = app.agents === undefined ? undefined : await ownerOf(config);

    if (owner === undefined || app.agents === undefined)
    {
        return undefined;
    }

    const [own, deployments, rows] = await Promise.all([
        config.store.getAppCredential(config.tenantId, app.id, personHolder(owner)),
        config.store.listInstances(config.tenantId),
        config.store.listAppCredentials(config.tenantId),
    ]);
    const registered = new Map(rows.filter((row) => row.appId === app.id && row.kind === "agent").map((row) => [holderAgent(row.holder), row]));
    const agents = deployments.filter((deployment) => deployment.status !== "archived").map((deployment): AgentAccount =>
    {
        const row = registered.get(deployment.id);
        const view = connectionView(row, app.server.url);
        const state = row === undefined ? "not-registered" : view.state === "connected" ? "registered" : "needs-reregister";

        return { deploymentId: deployment.id, name: deployment.name, state, ...(row?.scope === undefined || state !== "registered" ? {} : { scope: row.scope }) };
    });

    return {
        ...(app.agents.manageUrl === undefined ? {} : { manageUrl: app.agents.manageUrl }),
        ready: connectionView(own, app.server.url).state === "connected" && coversScope(own?.scope, app.agents.scope),
        agents,
    };
};
