import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { conversationFor, SESSION_META, type AppConversation } from "@os-playground/apps";

import { auditAppCall, withGrants } from "./app-consent";
import { getApp } from "./apps";
import { type KernelConfig } from "./config";

/**
 * 앱이 대화를 읽는 열쇠와 읽기 API.
 *
 * ⚠ **열쇠는 한 조직의 앱 하나 · 세션 하나에만 듣는다.** 서버의 비밀로 서명한 토큰이고 한 시간 뒤에 끝난다. 조직은 서명한 본문에 들어
 *    있어서 사람의 쿠키 없이 들어온 앱의 부름이 어느 조직인지 이 열쇠가 정한다(`grantTenant`, 12단계). 비밀은 `KERNEL_APP_SECRET`
 *    이 없으면 프로세스가 뜰 때 새로 만든다. 그래서 서버가 다시 뜨면 앞서 준 열쇠는 듣지 않는다(v0).
 * ⚠ **앱에 열쇠를 주는 길은 셋이다.** 화면에는 도구 답의 `_meta["os-playground/session"]` 으로, 화면이 부른 도구에는 도구 호출의
 *    `_meta["os-playground/session"]` 으로, 모델이 부른 도구에는 MCP 요청의 머리(`x-os-playground-*`)로 준다. 웹훅에는 머리
 *    `x-os-playground-token` 으로 준다. 모양은 `{ id, token, messagesUrl, apiUrl }` 이다. `apiUrl` 은 9단계의 앱 API(메모리 · 드라이브 ·
 *    알림 · 다시 깨우기)가 서는 자리다(`app-api.ts`).
 * ⚠ 읽는 범위는 앱이 지금 가진 권한이 정한다(`@os-playground/apps` 의 `conversationFor`, 동의는 `app-consent.ts`). 대화는 장부의 사건에서 읽는다.
 *    읽을 때마다 앱이 한 일(`conversation.read`)로 남긴다.
 */
export { SESSION_META };

const LIFETIME_MS = 60 * 60 * 1000;

const holder = globalThis as typeof globalThis & { osPlaygroundAppSecret?: Buffer };

const secret = (): Buffer =>
{
    const fromEnv = process.env.KERNEL_APP_SECRET ?? "";

    holder.osPlaygroundAppSecret ??= fromEnv === "" ? randomBytes(32) : Buffer.from(fromEnv, "utf8");

    return holder.osPlaygroundAppSecret;
};

const sign = (body: string): string => createHmac("sha256", secret()).update(body).digest("base64url");

/**
 * 서버의 비밀로 서명한 열쇠. 본문은 `claims` 이고 `e` 가 끝나는 때(밀리초)다. 앱의 열쇠와 시스템 도구의 열쇠(`system-tools/remote.ts`)가 함께 쓴다.
 *
 * ⚠ 열쇠의 종류는 본문의 `k` 로 구분한다. 앱의 열쇠는 `k: "app"` 과 `a`(앱)를, 시스템 도구의 열쇠는 `k: "os"` 를 싣고, 읽는 쪽이 제 종류인지
 *    확인한다. 한 종류의 열쇠를 다른 창구에 내도 듣지 않는다.
 */
export const signedToken = (claims: Readonly<Record<string, unknown>>): string =>
{
    const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");

    return `${body}.${sign(body)}`;
};

const APP_TOKEN = "app";

export const grantToken = (appId: string, sessionId: string, tenantId: string, now: Date): string =>
    signedToken({ k: APP_TOKEN, a: appId, s: sessionId, t: tenantId, e: now.getTime() + LIFETIME_MS });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 서명이 맞고 끝나지 않은 열쇠의 본문. 아니면 `undefined` 다 */
export const claimsOf = (token: string, now: Date): Record<string, unknown> | undefined =>
{
    const [body, signature, ...rest] = token.split(".");

    if (body === undefined || signature === undefined || rest.length > 0)
    {
        return undefined;
    }

    const expected = Buffer.from(sign(body));
    const given = Buffer.from(signature);

    if (expected.length !== given.length || !timingSafeEqual(expected, given))
    {
        return undefined;
    }

    try
    {
        const claims: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));

        return isRecord(claims) && typeof claims.e === "number" && claims.e > now.getTime() ? claims : undefined;
    }
    catch
    {
        return undefined;
    }
};

/** 열쇠가 그 조직의 그 앱 · 그 세션의 것인가 */
export const verifyGrant = (token: string, appId: string, sessionId: string, tenantId: string, now: Date): boolean =>
{
    const claims = claimsOf(token, now);

    return claims !== undefined && claims.k === APP_TOKEN && claims.a === appId && claims.s === sessionId && claims.t === tenantId;
};

/** 열쇠가 정한 조직. 서명이 틀리거나 끝났으면 `undefined` 다. 앱 API 의 창구가 이 조직의 시스템으로 커널을 부른다 */
export const grantTenant = (token: string, now: Date = new Date()): string | undefined =>
{
    const claims = claimsOf(token, now);

    return claims?.k === APP_TOKEN && typeof claims.t === "string" ? claims.t : undefined;
};

/** 창의 바깥 주소. 앱이 읽기 API 를 부를 자리다. `OS_PUBLIC_URL` 이 없으면 개발 포트다 */
export const publicUrl = (env: NodeJS.ProcessEnv = process.env): string =>
    ((env.OS_PUBLIC_URL ?? "") === "" ? `http://127.0.0.1:${env.PORT ?? "3800"}` : (env.OS_PUBLIC_URL ?? "")).replace(/\/$/, "");

/** 읽기 API 의 주소. 창의 라우트 `GET /api/apps/[id]/sessions/[sessionId]/messages` 와 같아야 한다 */
export const messagesUrl = (appId: string, sessionId: string, env: NodeJS.ProcessEnv = process.env): string =>
    `${publicUrl(env)}/api/apps/${encodeURIComponent(appId)}/sessions/${encodeURIComponent(sessionId)}/messages`;

/** 앱 API 의 뿌리. 그 아래에 `memory` · `drive` · `notify` · `schedule` 이 선다(창의 라우트 `/api/apps/[id]/sessions/[sessionId]/…`) */
export const appApiUrl = (appId: string, sessionId: string, env: NodeJS.ProcessEnv = process.env): string =>
    `${publicUrl(env)}/api/apps/${encodeURIComponent(appId)}/sessions/${encodeURIComponent(sessionId)}`;

export interface SessionGrant
{
    readonly id: string;
    readonly token: string;
    readonly messagesUrl: string;
    readonly apiUrl: string;
}

export const sessionGrant = (appId: string, sessionId: string, tenantId: string, now: Date = new Date()): SessionGrant =>
    ({ id: sessionId, token: grantToken(appId, sessionId, tenantId, now), messagesUrl: messagesUrl(appId, sessionId), apiUrl: appApiUrl(appId, sessionId) });

/** 모델이 부른 도구에 열쇠를 싣는 MCP 요청의 머리 */
export const grantHeaders = (grant: SessionGrant): Readonly<Record<string, string>> => ({
    "x-os-playground-session": grant.id,
    "x-os-playground-token": grant.token,
    "x-os-playground-messages-url": grant.messagesUrl,
    "x-os-playground-api-url": grant.apiUrl,
});

export type MessagesResult =
    | { readonly ok: true; readonly conversation: AppConversation }
    | { readonly ok: false; readonly status: 401 | 404 };

/** 읽기 API. 열쇠가 그 앱 · 그 세션의 것이어야 하고, 이 창의 테넌트의 세션이어야 한다 */
export const appMessages = async (appId: string, sessionId: string, token: string, config: KernelConfig, now: Date = new Date()): Promise<MessagesResult> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, status: 404 };
    }

    if (!verifyGrant(token, appId, sessionId, config.tenantId, now))
    {
        await auditAppCall({ appId, api: "conversation.read", status: 401 }, config, now);

        return { ok: false, status: 401 };
    }

    const record = await config.store.getSession(config.tenantId, sessionId);

    if (record === undefined)
    {
        return { ok: false, status: 404 };
    }

    const conversation = conversationFor(await withGrants(app, config), await config.store.readEvents(sessionId));

    await auditAppCall({ appId, api: "conversation.read", status: 200, sessionId, ...(record.instanceId === undefined ? {} : { deploymentId: record.instanceId }), detail: { scope: conversation.scope } }, config, now);

    return { ok: true, conversation };
};
