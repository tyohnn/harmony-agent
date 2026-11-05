import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { allowOf, cspOf, DEFAULT_SANDBOX_ORIGIN, labelOfHost, permissionsOf, prefersBorderOf, sandboxLabel, sandboxOrigin, sandboxSuffix, type WidgetPermission } from "@os-playground/apps";

import { publicUrl } from "./grants";

/**
 * 화면의 샌드박스 프록시 주소. 창이 화면 틀을 읽을 때 서버가 주소를 지어 서명하고, 프록시 라우트(`/sandbox`)는 서명을 확인한
 * 값으로만 CSP 머리를 건다.
 *
 * ⚠ **CSP 는 서버가 짓는다.** 창이 주소를 지으면 화면이 제 프록시를 다른 주소로 다시 띄워 CSP 를 넓힐 수 있다. 그래서 주소에는
 *    서버가 서명한 토큰 하나만 싣고, 그 안에 이름 · CSP · 부모(창의 출처) · allow 가 든다. 다른 앱의 이름으로는 쓰지 못한다.
 * ⚠ 부모의 출처는 프록시 응답의 `frame-ancestors` 가 된다. 다른 사이트가 이 프록시를 띄워 앱의 출처에서 HTML 을 돌리지 못한다.
 * ⚠ 비밀은 `KERNEL_APP_SECRET` 에서 이 쓰임의 열쇠를 따로 뽑고, 없으면 프로세스가 뜰 때 새로 만든다. 서버가 다시 뜨면 앞서 준
 *    주소는 듣지 않고, 창은 화면 틀을 다시 읽을 때 새 주소를 받는다.
 */
export interface WidgetSandbox
{
    /** 프록시 iframe 의 주소 */
    readonly url: string;
    /** 화면의 출처. 창은 이 출처에서 온 메시지만 듣고 이 출처로만 보낸다 */
    readonly origin: string;
    /** 프록시와 화면 iframe 의 `allow` */
    readonly allow: string;
    readonly permissions: Readonly<Partial<Record<WidgetPermission, Record<string, never>>>>;
    readonly prefersBorder?: boolean;
}

export interface OpenedSandbox
{
    readonly csp: string;
    readonly parent: string;
    readonly allow: string;
}

const holder = globalThis as typeof globalThis & { osPlaygroundSandboxSecret?: Buffer };

const secret = (): Buffer =>
{
    const fromEnv = process.env.KERNEL_APP_SECRET ?? "";

    holder.osPlaygroundSandboxSecret ??= fromEnv === "" ? randomBytes(32) : createHmac("sha256", fromEnv).update("os-playground/widget-sandbox").digest();

    return holder.osPlaygroundSandboxSecret;
};

const sign = (body: string): string => createHmac("sha256", secret()).update(body).digest("base64url");

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 화면 출처의 틀. `WIDGET_SANDBOX_ORIGIN` 이 없으면 `http://{label}.sandbox.localhost:{port}` 다 */
export const sandboxTemplate = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.WIDGET_SANDBOX_ORIGIN ?? "") === "" ? DEFAULT_SANDBOX_ORIGIN : (env.WIDGET_SANDBOX_ORIGIN ?? DEFAULT_SANDBOX_ORIGIN);

/** 앱의 화면 하나가 설 프록시. `parent` 는 화면 틀을 읽은 창의 출처다 */
export const widgetSandbox = (appId: string, resourceMeta: unknown, parent: string, env: NodeJS.ProcessEnv = process.env): WidgetSandbox =>
{
    const template = sandboxTemplate(env);
    const label = sandboxLabel(appId, resourceMeta);
    const origin = sandboxOrigin(template, label, new URL(parent).port);
    const csp = cspOf(resourceMeta, { origins: [parent, new URL(publicUrl(env)).origin], hostSuffix: sandboxSuffix(template) });
    const allow = allowOf(resourceMeta);
    const body = Buffer.from(JSON.stringify({ l: label, c: csp, p: parent, a: allow }), "utf8").toString("base64url");
    const border = prefersBorderOf(resourceMeta);

    return {
        url: `${origin}/sandbox?t=${body}.${sign(body)}`,
        origin,
        allow,
        permissions: permissionsOf(resourceMeta),
        ...(border === undefined ? {} : { prefersBorder: border }),
    };
};

/** 프록시 라우트가 받은 토큰을 연다. 서명이 맞고 요청의 Host 가 토큰의 이름일 때만 값을 돌려준다 */
export const openSandbox = (token: string, host: string, env: NodeJS.ProcessEnv = process.env): OpenedSandbox | undefined =>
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
        const label = labelOfHost(host, sandboxSuffix(sandboxTemplate(env)));

        return isRecord(claims) && typeof claims.c === "string" && typeof claims.p === "string" && typeof claims.a === "string" && label !== undefined && claims.l === label
            ? { csp: claims.c, parent: claims.p, allow: claims.a }
            : undefined;
    }
    catch
    {
        return undefined;
    }
};
