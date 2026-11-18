import { randomUUID } from "node:crypto";

import {
    agentHolder,
    clientAssertionClaims,
    clientCredentialsBody,
    credentialFits,
    readTokens,
    sealContext,
    tokenErrorOf,
    type AppCredential,
    type AppManifest,
} from "@os-playground/apps";

import { getApp } from "../apps";
import { assertionKeys, signJwt } from "../assertion-keys";
import type { KernelConfig } from "../config";
import { errorText } from "../failure";
import { openAgentSecrets, ownerOf, type AgentSecrets } from "./agents";
import { credentialFields, markReconnect, openVault, sealJson, type Bearer } from "./credentials";
import { postForm } from "./http";

/**
 * 배포된 에이전트의 에이전트 계정의 토큰(`./agents` 의 설명). 끝나 가거나 401 이면 그 줄의 잠금 안에서 다시 서명해 받고, 앱이 거절하면 「다시 등록」으로 적는다.
 */

/** 앱이 클라이언트를 거절했다. 「다시 등록」으로 적는다 */
const rejected = async (config: KernelConfig, credential: AppCredential, now: Date): Promise<Bearer> =>
{
    await markReconnect(config, credential, "revoked", now);

    return { kind: "reconnect", reason: "revoked" };
};

/** 우리 키로 서명한 증서를 토큰 끝점에 내밀어 토큰을 받고 봉인한다 */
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
 * 「권한 확인」. 소유자가 앱에서 에이전트의 권한을 바꾼 뒤 누른다. 받아 둔 토큰을 버리고 다시 서명해 받아, 앱이 지금 그 배포된 에이전트에게 준 범위를 돌려준다.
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
