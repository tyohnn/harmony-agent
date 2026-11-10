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

/** 화면이 설 샌드박스 프록시. 서버가 주소를 짓고 서명한다(`widgetSandbox`) */
export interface WidgetSandbox
{
    readonly url: string;
    readonly origin: string;
    readonly allow: string;
    readonly permissions: Readonly<Record<string, Record<string, never>>>;
    readonly prefersBorder?: boolean;
}

export interface WidgetResource
{
    readonly html: string;
    readonly mimeType?: string;
    readonly meta?: unknown;
    readonly name?: string;
    readonly grant?: SessionGrant;
    readonly sandbox: WidgetSandbox;
}

export interface SessionFile
{
    readonly fileId: string;
    readonly fileName: string;
    readonly mimeType: string;
}

/** 실패에 `connect` 가 서면 앱에 연결하거나 다시 연결하거나 권한을 더 받아야 한다 */
export type Outcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string; readonly connect?: true };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const connectOf = (body: unknown): { connect?: true } => (isRecord(body) && body.connect === true ? { connect: true } : {});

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

export const sandboxOf = (value: unknown): WidgetSandbox | undefined =>
{
    if (!isRecord(value) || typeof value.url !== "string" || typeof value.origin !== "string" || typeof value.allow !== "string")
    {
        return undefined;
    }

    const permissions = isRecord(value.permissions) ? Object.fromEntries(Object.keys(value.permissions).map((key) => [key, {}])) : {};

    return { url: value.url, origin: value.origin, allow: value.allow, permissions, ...(typeof value.prefersBorder === "boolean" ? { prefersBorder: value.prefersBorder } : {}) };
};

/** 앱 서버의 화면 틀과, 세션을 주면 그 세션을 읽는 열쇠. 세션이 없으면 드라이브에서 연 화면이라 부른 사람의 연결로 읽는다 */
export const readResource = async (appId: string, uri: string, sessionId: string | undefined): Promise<Outcome<WidgetResource>> =>
{
    const got = await request(paths.appResourceApi(appId, uri, sessionId));

    if (!got.ok)
    {
        return got;
    }

    const body = got.value;
    const sandbox = isRecord(body) ? sandboxOf(body.sandbox) : undefined;

    return isRecord(body) && typeof body.html === "string" && sandbox !== undefined
        ? {
            ok: true,
            value: {
                html: body.html,
                ...(typeof body.mimeType === "string" ? { mimeType: body.mimeType } : {}),
                ...(body.meta === undefined ? {} : { meta: body.meta }),
                ...(typeof body.name === "string" ? { name: body.name } : {}),
                ...(isGrant(body.grant) ? { grant: body.grant } : {}),
                sandbox,
            },
        }
        : { ok: false, error: "앱 화면을 읽지 못했어요." };
};

export interface ToolProgress
{
    readonly progress: number;
    readonly total?: number;
    readonly message?: string;
}

export interface CallOptions
{
    readonly locale: string;
    readonly signal: AbortSignal;
    readonly onProgress: (progress: ToolProgress) => void;
}

const progressOf = (line: Record<string, unknown>): ToolProgress | undefined =>
    typeof line.progress === "number"
        ? { progress: line.progress, ...(typeof line.total === "number" ? { total: line.total } : {}), ...(typeof line.message === "string" ? { message: line.message } : {}) }
        : undefined;

/** 흘러온 NDJSON 한 줄을 읽는다. 진행이면 알리고, 끝이면 결과를 돌려준다 */
const lineOf = (text: string, options: CallOptions): Outcome<unknown> | undefined =>
{
    let line: unknown;

    try
    {
        line = JSON.parse(text);
    }
    catch
    {
        return undefined;
    }

    if (!isRecord(line))
    {
        return undefined;
    }

    switch (line.type)
    {
        case "progress":
        {
            const progress = progressOf(line);

            if (progress !== undefined)
            {
                options.onProgress(progress);
            }

            return undefined;
        }
        case "result":
            return { ok: true, value: line.result };
        case "error":
            return { ok: false, error: typeof line.error === "string" ? line.error : "앱에 닿지 않아요.", ...connectOf(line) };
        default:
            return undefined;
    }
};

/**
 * 화면이 부른 도구를 그 앱 서버로 넘긴다. 답은 MCP 의 CallToolResult 그대로다.
 *
 * ⚠ 답을 NDJSON 으로 흘려 받아 진행을 알린다. `signal` 로 끊으면 서버도 앱 서버에 보낸 호출을 끊는다. 끊은 호출은 `cancelled` 다.
 */
export const callTool = async (appId: string, name: string, args: Readonly<Record<string, unknown>>, sessionId: string | undefined, options: CallOptions): Promise<Outcome<unknown> | "cancelled"> =>
{
    try
    {
        const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
        const response = await fetch(paths.appToolsApi(appId), { ...json({ name, arguments: args, ...(sessionId === undefined ? { drive: true } : { sessionId }), locale: options.locale, userAgent: navigator.userAgent, timeZone, stream: true }), signal: options.signal });

        if (!response.ok || response.body === null)
        {
            const body: unknown = await response.json().catch(() => null);

            return { ok: false, error: isRecord(body) && typeof body.error === "string" ? body.error : "앱에 닿지 않아요.", ...connectOf(body) };
        }

        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";

        for (;;)
        {
            const { done, value } = await reader.read();

            buffer += value ?? "";

            const lines = buffer.split("\n");

            buffer = lines.pop() ?? "";

            for (const text of lines)
            {
                const outcome = lineOf(text, options);

                if (outcome !== undefined)
                {
                    return outcome;
                }
            }

            if (done)
            {
                return lineOf(buffer, options) ?? { ok: false, error: "앱에 닿지 않아요." };
            }
        }
    }
    catch
    {
        return options.signal.aborted ? "cancelled" : { ok: false, error: "앱에 닿지 않아요." };
    }
};

/** 화면이 묻는 앱 서버의 목록. 그 화면이 선 세션을 함께 보내 세션이 도는 환경의 앱 자격 증명을 따르게 한다(세션이 없으면 부른 사람의 연결) */
export const widgetList = async (appId: string, kind: "tools" | "resources" | "templates", sessionId: string | undefined): Promise<Outcome<unknown>> => request(paths.appListsApi(appId, kind, sessionId));

/** 화면이 올린 파일을 그 세션의 첨부로 둔다 */
export const uploadWidgetFile = async (sessionId: string, toolUseId: string, file: { readonly name: string; readonly mimeType: string; readonly data: string }): Promise<Outcome<unknown>> =>
    request(paths.widgetFilesApi(sessionId, toolUseId), json(file));

/** 세션의 파일 하나를 내려받는 서명한 주소 */
export const fileDownloadUrl = async (sessionId: string, fileId: string): Promise<Outcome<unknown>> => request(paths.attachmentUrlApi(sessionId, fileId), { method: "POST" });

/** 세션의 파일. 화면의 `selectFiles` 가 고를 목록이다 */
export const sessionFiles = async (sessionId: string): Promise<ReadonlyArray<SessionFile>> =>
{
    const got = await request(paths.sessionAttachmentsApi(sessionId));
    const files = got.ok && isRecord(got.value) && Array.isArray(got.value.files) ? got.value.files : [];

    return files.flatMap((file: unknown): ReadonlyArray<SessionFile> =>
        (isRecord(file) && typeof file.fileId === "string" && typeof file.fileName === "string" && typeof file.mimeType === "string" ? [{ fileId: file.fileId, fileName: file.fileName, mimeType: file.mimeType }] : []));
};

export type WidgetRequest =
    | { readonly action: "message"; readonly text: string }
    | { readonly action: "context"; readonly text: string }
    | { readonly action: "state"; readonly state: unknown };

/** 화면이 세션에 하는 일(말 보내기 · 문맥 붙이기 · 화면 상태) */
export const widgetRequest = async (sessionId: string, toolUseId: string, body: WidgetRequest): Promise<Outcome<unknown>> =>
    request(paths.widgetApi(sessionId, toolUseId), json(body));

/** 설치한 앱을 지운다 */
export const removeApp = async (appId: string): Promise<Outcome<unknown>> => request(paths.appApi(appId), { method: "DELETE" });

/** 앱 연결을 끊는다. `holder` 를 주면 그 배포의 연결이다 */
export const disconnectApp = async (appId: string, holder?: string): Promise<Outcome<unknown>> => request(paths.appConnectionApi(appId, holder), { method: "DELETE" });
