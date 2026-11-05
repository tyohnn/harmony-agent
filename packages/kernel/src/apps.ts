import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { decodeManifest, mergeResourceMeta, widgetCallable, type AppManifest, type ManifestResult } from "@os-playground/apps";

import { listAllTools, listingMeta, requestOptions, type CallOptions } from "./app-catalog";

import { LOCAL_TENANT, type KernelConfig } from "./config";
import { AppAuthError, withAppClient, type AppSession, type AuthFailure } from "./mcp-client";

/**
 * 설치한 앱과 그 앱의 MCP 서버(7단계 App SDK v0).
 *
 * ⚠ **설치한 앱은 조직마다 JSON 파일 하나에 둔다**(`appsFile`). 로컬 조직은 `.sessions/apps.json`(테스트와 e2e 는 `KERNEL_APPS`)이고,
 *    다른 조직은 그 옆의 `apps.<조직>.json` 이다(12단계). 장부의 포트에 넣지 않은 까닭은
 *    `docs/decisions/2026-11-05-앱은-MCP-서버와-웹훅과-읽기-API-로-선다.md` 에, 12단계에도 파일로 둔 까닭은
 *    `docs/decisions/2026-11-05-행위자는-요청마다-경계에서-넘기고-조직은-쿠키에-둔다.md` 에 적었다.
 * ⚠ **MCP 클라이언트는 부를 때마다 붙고 끊는다**(`mcp-client.ts`). 2026-07-28 을 먼저 묻고 옛 서버에는 2025-11-25 로 붙으며, 금고에 토큰이
 *    있으면 싣는다(7b-2). 인증에서 막히면 `auth-required` · `needs-reconnect` · `insufficient-scope` 로 답한다.
 * ⚠ 클라이언트는 MCP Apps 확장(`io.modelcontextprotocol/ui`)을 받는다고 알린다. 앱 서버가 그것을 보고 화면 틀이 있는 도구를 낸다.
 * ⚠ 화면이 부르는 도구는 그 앱의 서버로만 간다(다른 앱으로 건너가지 못한다). `visibility` 에 `app` 이 없는 도구는 거절한다.
 */
const TIMEOUT_MS = 8_000;

export const appsFile = (root: string, tenantId: string, env: NodeJS.ProcessEnv = process.env): string =>
{
    const base = (env.KERNEL_APPS ?? "") === "" ? join(root, ".sessions", "apps.json") : (env.KERNEL_APPS ?? "");

    return tenantId === LOCAL_TENANT.id ? base : `${base.replace(/\.json$/, "")}.${tenantId}.json`;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

const readFile = (file: string): ReadonlyArray<unknown> =>
{
    if (!existsSync(file))
    {
        return [];
    }

    try
    {
        const body: unknown = JSON.parse(readFileSync(file, "utf8"));

        return isRecord(body) && Array.isArray(body.apps) ? body.apps : [];
    }
    catch
    {
        return [];
    }
};

const writeApps = (file: string, apps: ReadonlyArray<AppManifest>): void =>
{
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ apps }, null, 4)}\n`);
};

/** 설치한 앱. 읽지 못하는 줄은 건너뛴다 */
export const listApps = async (config: KernelConfig): Promise<ReadonlyArray<AppManifest>> =>
    readFile(appsFile(config.root, config.tenantId)).flatMap((raw) =>
    {
        const result = decodeManifest(raw);

        return result.ok ? [result.manifest] : [];
    });

export const getApp = async (id: string, config: KernelConfig): Promise<AppManifest | undefined> => (await listApps(config)).find((app) => app.id === id);

/** 앱을 설치한다. 같은 번호가 있으면 바꾼다 */
export const installApp = async (input: unknown, config: KernelConfig): Promise<ManifestResult> =>
{
    const result = decodeManifest(input);

    if (result.ok)
    {
        writeApps(appsFile(config.root, config.tenantId), [...(await listApps(config)).filter((app) => app.id !== result.manifest.id), result.manifest]);
    }

    return result;
};

export const uninstallApp = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const apps = await listApps(config);

    if (!apps.some((app) => app.id === id))
    {
        return false;
    }

    writeApps(appsFile(config.root, config.tenantId), apps.filter((app) => app.id !== id));

    return true;
};

/** 앱의 MCP 서버에 붙어 일을 하고 끊는다(`mcp-client.ts`). 화면의 목록 읽기(`widget-calls.ts`)도 이 길을 지난다 */
export const withClient = async <T>(app: AppManifest, config: KernelConfig, work: (client: AppSession["client"]) => Promise<T>): Promise<T> =>
    withAppClient(app, config, async (session) => work(session.client), TIMEOUT_MS);

export interface AppToolInfo
{
    readonly name: string;
    readonly description?: string;
    readonly inputSchema?: unknown;
    /** MCP 의 도구 주석(`readOnlyHint` · `destructiveHint` 등). 앱이 스스로 적은 것이라 힌트로만 읽는다 */
    readonly annotations?: { readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean };
    readonly meta?: unknown;
}

export type AppFailure = "missing-app" | "unreachable" | "not-found" | "forbidden" | "invalid" | "cancelled" | AuthFailure;

/** 앱 서버를 부르다 난 오류의 까닭. 인증에서 막혔으면 그 까닭이고, 그 밖에는 닿지 않은 것이다 */
export const failureOf = (error: unknown): AppFailure => (error instanceof AppAuthError ? error.reason : "unreachable");

/** 앱 서버의 도구 목록. 인증에서 막히면 그 까닭을 돌려준다(실물 차례는 연결하지 않은 앱을 모델에 넘기지 않는다) */
export const appToolList = async (app: AppManifest, config: KernelConfig): Promise<AppResult<ReadonlyArray<AppToolInfo>>> =>
    withClient(app, config, async (client): Promise<AppResult<ReadonlyArray<AppToolInfo>>> => ({
        ok: true,
        value: (await listAllTools(client)).map((tool) => ({
            name: tool.name,
            ...(tool.description === undefined ? {} : { description: tool.description }),
            inputSchema: tool.inputSchema,
            ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
            ...(tool._meta === undefined ? {} : { meta: tool._meta }),
        })),
    })).catch((error: unknown) => ({ ok: false, reason: failureOf(error) }));

/** 앱 서버의 도구 목록. 서버에 닿지 않거나 인증에서 막히면 빈 목록이다 */
export const appTools = async (app: AppManifest, config: KernelConfig): Promise<ReadonlyArray<AppToolInfo>> =>
{
    const listed = await appToolList(app, config);

    return listed.ok ? listed.value : [];
};

export type AppResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: AppFailure };

export interface AppResource
{
    readonly html: string;
    readonly mimeType?: string;
    readonly meta?: unknown;
}

const decodeBlob = (blob: string): string => Buffer.from(blob, "base64").toString("utf8");

const withMeta = (meta: unknown): { meta?: unknown } => (meta === undefined ? {} : { meta });

/** 앱 서버에서 화면 틀(`ui://` 리소스)을 읽는다 */
export const appResource = async (appId: string, uri: string, config: KernelConfig): Promise<AppResult<AppResource>> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    if (!uri.startsWith("ui://"))
    {
        return { ok: false, reason: "not-found" };
    }

    try
    {
        // ⚠ 목록(`resources/list`)에 적은 `_meta.ui` 도 읽는다. 읽은 답에 없으면 목록의 것을 쓴다(`mergeResourceMeta`)
        const [read, listed] = await withClient(app, config, async (client) => Promise.all([client.readResource({ uri }, { timeout: TIMEOUT_MS }), listingMeta(client, uri)]));
        const content = read.contents.find((item) => item.uri === uri) ?? read.contents[0];
        const html = content === undefined ? undefined : "text" in content && typeof content.text === "string" ? content.text : "blob" in content && typeof content.blob === "string" ? decodeBlob(content.blob) : undefined;

        return content === undefined || html === undefined
            ? { ok: false, reason: "not-found" }
            : { ok: true, value: { html, ...(content.mimeType === undefined ? {} : { mimeType: content.mimeType }), ...withMeta(mergeResourceMeta(listed, content._meta)) } };
    }
    catch (error)
    {
        return { ok: false, reason: failureOf(error) };
    }
};

/**
 * 화면이 부른 도구를 그 앱의 서버로 넘긴다. 모델을 지나지 않는다.
 *
 * ⚠ `meta` 는 도구 호출의 `_meta` 로 함께 간다. 창이 세션 번호와 범위가 좁은 토큰을 여기에 싣는다(`grants.ts`).
 * ⚠ 제한 시간 · 진행 알림 · 멈춤 · 파일 매개변수는 `options` 가 정한다(`app-catalog.ts`).
 */
export const callAppTool = async (appId: string, name: string, args: Readonly<Record<string, unknown>>, meta: Readonly<Record<string, unknown>>, config: KernelConfig, options: CallOptions = {}): Promise<AppResult<unknown>> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return { ok: false, reason: "missing-app" };
    }

    try
    {
        return await withClient(app, config, async (client): Promise<AppResult<unknown>> =>
        {
            const tool = (await listAllTools(client)).find((found) => found.name === name);

            if (tool === undefined)
            {
                return { ok: false, reason: "not-found" };
            }

            if (!widgetCallable(tool._meta))
            {
                return { ok: false, reason: "forbidden" };
            }

            const prepared = options.prepare === undefined ? args : await options.prepare(tool._meta, args);

            if (prepared === undefined)
            {
                return { ok: false, reason: "invalid" };
            }

            return { ok: true, value: await client.callTool({ name, arguments: { ...prepared }, _meta: { ...meta } }, { ...requestOptions(options), toolDefinition: tool }) };
        });
    }
    catch (error)
    {
        return { ok: false, reason: options.signal?.aborted === true ? "cancelled" : failureOf(error) };
    }
};
