"use client";

import { paths } from "@/lib/paths";

/**
 * 창이 앱 API 를 부르는 자리. 화면의 호스트(`components/apps`)가 fetch 를 직접 쓰지 않고 이 함수들을 부른다.
 *
 * ⚠ 실패는 던지지 않고 `{ ok: false, error }` 로 돌려준다. `error` 는 서버가 답한 해요체 문장이다.
 */
export interface SessionGrant
{
    readonly id: string;
    readonly token: string;
    readonly messagesUrl: string;
}

export interface WidgetResource
{
    readonly html: string;
    readonly mimeType?: string;
    readonly meta?: unknown;
    readonly name?: string;
    readonly grant?: SessionGrant;
}

export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const request = async (url: string, init?: RequestInit): Promise<Outcome<unknown>> =>
{
    try
    {
        const response = await fetch(url, init);
        const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);

        return response.ok ? { ok: true, value: body } : { ok: false, error: isRecord(body) && typeof body.error === "string" ? body.error : "앱에 닿지 않아요." };
    }
    catch
    {
        return { ok: false, error: "앱에 닿지 않아요." };
    }
};

const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

const isGrant = (value: unknown): value is SessionGrant => isRecord(value) && typeof value.id === "string" && typeof value.token === "string" && typeof value.messagesUrl === "string";

/** 앱 서버의 화면 틀과, 세션을 주면 그 세션을 읽는 열쇠 */
export const readResource = async (appId: string, uri: string, sessionId: string): Promise<Outcome<WidgetResource>> =>
{
    const got = await request(paths.appResourceApi(appId, uri, sessionId));

    if (!got.ok)
    {
        return got;
    }

    const body = got.value;

    return isRecord(body) && typeof body.html === "string"
        ? {
            ok: true,
            value: {
                html: body.html,
                ...(typeof body.mimeType === "string" ? { mimeType: body.mimeType } : {}),
                ...(body.meta === undefined ? {} : { meta: body.meta }),
                ...(typeof body.name === "string" ? { name: body.name } : {}),
                ...(isGrant(body.grant) ? { grant: body.grant } : {}),
            },
        }
        : { ok: false, error: "앱 화면을 읽지 못했어요." };
};

/** 화면이 부른 도구를 그 앱 서버로 넘긴다. 답은 MCP 의 CallToolResult 그대로다 */
export const callTool = async (appId: string, name: string, args: Readonly<Record<string, unknown>>, sessionId: string): Promise<Outcome<unknown>> =>
    request(paths.appToolsApi(appId), json({ name, arguments: args, sessionId }));

export type WidgetRequest =
    | { readonly action: "message"; readonly text: string }
    | { readonly action: "context"; readonly text: string }
    | { readonly action: "state"; readonly state: unknown };

/** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
export const widgetRequest = async (sessionId: string, toolUseId: string, body: WidgetRequest): Promise<Outcome<unknown>> =>
    request(paths.widgetApi(sessionId, toolUseId), json(body));
