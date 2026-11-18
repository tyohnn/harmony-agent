import { canonicalResource, ORG_HOLDER, personHolder, sealContext, type CredentialHolder } from "@os-playground/apps";

import { openVault, sealJson } from "../app-auth/credentials";
import type { KernelConfig } from "../config";

/**
 * 시험이 금고에 곧바로 적는 연결 한 줄. 인가 서버를 거치지 않고, 로그인으로 받은 접근 토큰(끝나는 때 없음)이나 옛 API 키(`token`)를
 * 그 앱 · 주인의 문맥으로 봉인한다. 로그인의 흐름 자체는 `app-auth/connect.test.ts` 가 시험용 인가 서버로 잰다.
 */
const sealed = async (appId: string, serverUrl: string, config: KernelConfig, holder: CredentialHolder, kind: "oauth" | "token", value: unknown): Promise<void> =>
{
    const vault = openVault(config);
    const resource = canonicalResource(serverUrl);

    if (!vault.ok || resource === undefined)
    {
        throw new Error("금고나 서버 주소가 없어 연결을 적지 못했어요.");
    }

    await config.store.saveAppCredential(config.tenantId, {
        appId,
        holder,
        ...(kind === "token" ? { kind } : {}),
        status: "connected",
        resource,
        sealed: sealJson(vault.key, value, sealContext(config.tenantId, appId, "tokens", holder)),
        now: new Date().toISOString(),
    });
};

/** 주인을 주지 않으면 호출한 사람의 줄이다(연결은 사람마다만이다, 2026-11-18). 사람 없이 호출하면 옛 조직 공개 줄이다 */
const callerLine = (config: KernelConfig): CredentialHolder => (config.principal.kind === "person" ? personHolder(config.principal.userId) : ORG_HOLDER);

/** 로그인으로 맺은 연결. 접근 토큰은 끝나는 때가 없어 갱신하지 않는다 */
export const sealLogin = async (appId: string, accessToken: string, serverUrl: string, config: KernelConfig, holder: CredentialHolder = callerLine(config)): Promise<void> =>
    sealed(appId, serverUrl, config, holder, "oauth", { accessToken, tokenEndpoint: "https://auth.example.com/token", clientAuth: "none" });

/** 2026-11-18 전에 사람이 붙여 넣은 API 키로 맺은 연결 */
export const sealRetiredKey = async (appId: string, key: string, serverUrl: string, config: KernelConfig, holder: CredentialHolder = callerLine(config)): Promise<void> =>
    sealed(appId, serverUrl, config, holder, "token", { token: key });
