import { existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";

import type { Store } from "@os-playground/agents";
import { decodeManifest, legacyAppsOf, mergeResourceMeta, modelVisible, resultChallenge, securitySchemesOf, toolAccess, widgetCallable, type AppManifest, type InstallationSource, type ManifestResult } from "@os-playground/apps";

import { settleChallenge, toolConnection } from "./app-auth/challenge";
import { noteScopeShortfall } from "./app-auth/credentials";
import { listAllTools, listingMeta, requestOptions, type CallOptions } from "./app-catalog";
import { toolFilterOf } from "./app-tool-filter";
import { appOwnerOf, ensureTenant, LOCAL_TENANT, type KernelConfig } from "./config";
import { myInstallation, myInstallations } from "./installations";
import { AppAuthError, scopeChallengeOf, withAppClient, type AppSession, type AuthFailure } from "./mcp-client";

/**
 * 설치한 앱과 그 앱의 MCP 서버(7단계 App SDK v0).
 *
 * ⚠ **앱은 사람마다 추가한다**(2026-11-18). (조직, 사람, 앱 번호)마다 한 줄이고, 이 부름이 읽고 쓰는 줄은 실행 주체(`appOwnerOf`)의 것이다(`installations.ts`).
 *    실행 주체가 없는 부름(사람 없이 실행되는 길)에는 앱이 없고 추가하지도 못한다. 목록은 처음 추가한 턴이다.
 * ⚠ **지난 파일은 처음 읽을 때 DB 로 옮긴다**(`importLegacyApps`). 로컬 조직은 `.sessions/apps.json`, 다른 조직은 `.sessions/apps.<조직>.json`
 *    이다. 조직이 설치하던 파일이라 처음 읽은 사람의 줄로 옮긴다. DB 에 이미 있는 앱은 덮지 않고, 옮긴 파일은 `.imported` 를 붙여 남긴다. 그래야 DB 에서
 *    삭제한 앱이 파일에서 다시 살아나지 않는다. 사람 없이 읽으면 옮기지 않는다.
 *    메모리 DB(테스트 · DB 를 넣지 않은 서버)는 옮기지 않는다. 테스트가 저장소의 `.sessions` 를 읽거나 옮기지 않게 한다.
 * ⚠ **MCP 클라이언트는 호출할 때마다 붙고 끊는다**(`mcp-client.ts`). 2026-07-28 을 먼저 묻고 옛 서버에는 2025-11-25 로 붙으며, 금고에 토큰이
 *    있으면 싣는다(7b-2). 인증에서 막히면 `auth-required` · `needs-reconnect` · `insufficient-scope` 로 답한다.
 * ⚠ 클라이언트는 MCP Apps 확장(`io.modelcontextprotocol/ui`)을 받는다고 알린다. 앱 서버가 그것을 보고 화면 프레임이 있는 도구를 낸다.
 * ⚠ 화면이 호출하는 도구는 그 앱의 서버로만 간다(다른 앱으로 건너가지 못한다). `visibility` 에 `app` 이 없는 도구는 거절한다.
 * ⚠ 도구의 `securitySchemes`(ChatGPT)를 읽는다. SDK 는 도구 설명의 모르는 칸을 버리므로 `_meta.securitySchemes`(레퍼런스가 둔 거울)를 읽는다.
 *    연결하지 않은 앱의 `oauth2` 도구는 서버에 보내지 않고 연결부터 청하며, 범위가 모자라면 그 도구만 막고 「권한 더 받기」로 잇는다. 도구가 오류
 *    결과에 `mcp/www_authenticate` 를 싣거나 전송이 403 을 받으면 401 과 같은 처리기(`app-auth/challenge.ts`)로 그 도구의 이름과 함께 넘긴다.
 */
const TIMEOUT_MS = 8_000;

/** 12단계까지 설치한 앱을 두던 파일. DB 로 옮긴 뒤에는 `.imported` 가 붙는다 */
export const legacyAppsFile = (root: string, tenantId: string): string =>
    join(root, ".sessions", tenantId === LOCAL_TENANT.id ? "apps.json" : `apps.${tenantId}.json`);

// ⚠ `globalThis` 에 둔다. `next dev` 가 모듈을 다시 읽어도 DB 마다 · 조직마다 한 번만 옮긴다. 실패하면 삭제해 다음 부름이 다시 옮긴다
const holder = globalThis as typeof globalThis & { osPlaygroundLegacyApps?: WeakMap<Store, Map<string, Promise<void>>> };

const imports = (store: Store): Map<string, Promise<void>> =>
{
    holder.osPlaygroundLegacyApps ??= new WeakMap();

    const found = holder.osPlaygroundLegacyApps.get(store) ?? new Map<string, Promise<void>>();

    holder.osPlaygroundLegacyApps.set(store, found);

    return found;
};

const readLegacy = (file: string): unknown =>
{
    try
    {
        return JSON.parse(readFileSync(file, "utf8"));
    }
    catch
    {
        return null;
    }
};

/**
 * 지난 파일의 앱을 DB 로 옮긴다. 파일에 적힌 턴이 설치한 턴이라서 1밀리초씩 늦춘 때로 적는다. 옮긴 파일은 `.imported` 를 붙여 남긴다.
 * 다른 프로세스가 먼저 옮겨 파일이 없으면 아무것도 하지 않는다.
 */
const moveLegacyApps = async (config: KernelConfig, now: Date): Promise<void> =>
{
    const file = legacyAppsFile(config.root, config.tenantId);
    const owner = appOwnerOf(config);

    if (owner === undefined || !existsSync(file))
    {
        return;
    }

    const installed = new Set((await config.store.listAppInstallations(config.tenantId, owner)).map((row) => row.manifest.id));
    const legacy = legacyAppsOf(readLegacy(file)).filter((manifest) => !installed.has(manifest.id));

    await ensureTenant(config);

    for (const [index, manifest] of legacy.entries())
    {
        await config.store.saveAppInstallation(config.tenantId, owner, { manifest, now: new Date(now.getTime() + index).toISOString() });
    }

    try
    {
        renameSync(file, `${file}.imported`);
    }
    catch
    {
        // 다른 프로세스가 같은 파일을 먼저 옮겼다
    }
};

/** 그 조직의 지난 파일을 아직 옮기지 않았으면 옮긴다. 메모리 DB 와 사람 없는 부름은 옮기지 않는다 */
export const importLegacyApps = async (config: KernelConfig, now: Date = new Date()): Promise<void> =>
{
    if (config.store.kind === "memory" || appOwnerOf(config) === undefined)
    {
        return;
    }

    const started = imports(config.store);
    const running = started.get(config.tenantId) ?? moveLegacyApps(config, now).catch((error: unknown) =>
    {
        started.delete(config.tenantId);
        throw error;
    });

    started.set(config.tenantId, running);
    await running;
};

const decoded = (manifest: unknown): AppManifest | undefined =>
{
    const result = decodeManifest(manifest);

    return result.ok ? result.manifest : undefined;
};

/**
 * MCP 의 길에 서는 설치 줄의 매니페스트. 서버가 없거나(커넥터 없는 조직 앱) 보관한 조직 앱이면 `undefined` 다.
 *
 * ⚠ 보관한 조직 앱은 커넥터를 이었어도 싣지 않는다. 조직 앱은 지우지 못하므로(`removeApp`) 보관이 그 앱의 도구를 거두는 유일한 길이다(보안 리뷰 2026-11-17).
 */
const served = (row: { readonly manifest: unknown; readonly source?: InstallationSource }): AppManifest | undefined =>
    row.source?.kind === "org" && row.source.archived === true ? undefined : decoded(row.manifest);

/** 실행 주체가 추가한 앱. 처음 추가한 턴이고, 지금 규칙으로 읽지 못하는 줄과 보관한 조직 앱은 건너뛴다 */
export const listApps = async (config: KernelConfig): Promise<ReadonlyArray<AppManifest>> =>
{
    await importLegacyApps(config);

    return (await myInstallations(config)).flatMap((row) => served(row) ?? []);
};

/** 실행 주체가 추가한 앱 하나. 추가하지 않았으면 `undefined` 다 */
export const getApp = async (id: string, config: KernelConfig): Promise<AppManifest | undefined> =>
{
    await importLegacyApps(config);

    const row = await myInstallation(id, config);

    return row === undefined ? undefined : served(row);
};

/**
 * 실행 주체의 목록에 앱을 추가한다. 같은 번호가 있으면 매니페스트를 바꾸고 처음 추가한 때는 둔다. 사람이 없는 부름이면 추가하지 않는다.
 *
 * ⚠ 출처(`source`, 7c)를 주지 않으면 사설 앱이다. 커넥터나 스토어의 앱으로 추가한 것을 매니페스트로 다시 추가하면 사설 앱이 된다.
 * ⚠ 조직 앱은 이 길로 추가하지 않는다(`org-apps.ts` 의 `addOrgApp`).
 */
export const installApp = async (input: unknown, config: KernelConfig, now: Date = new Date(), source?: Exclude<InstallationSource, { readonly kind: "org" }>): Promise<ManifestResult> =>
{
    const result = decodeManifest(input);
    const owner = appOwnerOf(config);

    if (!result.ok)
    {
        return result;
    }

    if (owner === undefined)
    {
        return { ok: false, reason: "앱은 사람만 추가할 수 있어요." };
    }

    // ⚠ 조직 앱(2026-11-16)과 같은 번호는 받지 않는다. 같은 번호로 붙여 넣으면 조직 앱의 스킬이 엉뚱한 서버의 앱에 든다
    //    거절의 글에는 사람이 모르는 번호 대신 그 앱의 이름을 단다
    const orgApp = await config.store.getOrgApp(config.tenantId, result.manifest.id);

    if (orgApp !== undefined)
    {
        return { ok: false, reason: `이미 같은 앱이 있어요: ${orgApp.manifest.name}.` };
    }

    await importLegacyApps(config);
    await ensureTenant(config);

    const saved = await config.store.saveAppInstallation(config.tenantId, owner, { manifest: result.manifest, ...(source === undefined ? {} : { source }), now: now.toISOString() });

    return saved === undefined ? { ok: false, reason: "이 조직의 사람만 앱을 추가할 수 있어요." } : result;
};

/** 실행 주체의 목록에서 앱 하나를 뺀다. 다른 사람의 줄과 조직 앱의 등록 줄은 그대로다 */
export const uninstallApp = async (id: string, config: KernelConfig): Promise<boolean> =>
{
    const owner = appOwnerOf(config);

    await importLegacyApps(config);

    return owner !== undefined && config.store.deleteAppInstallation(config.tenantId, owner, id);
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
    /** 도구 설명의 `securitySchemes`. SDK 가 모르는 칸을 버려 대개 비고, `meta.securitySchemes` 의 거울을 읽는다 */
    readonly securitySchemes?: unknown;
}

/** `view-only` 는 세션을 보기만 하는 사람이 그 세션의 앱을 부른 것이다. 그 세션의 실행 주체가 아니면 그 사람의 연결로 앱을 부르지 않는다(2026-11-18) */
export type AppFailure = "missing-app" | "unreachable" | "not-found" | "forbidden" | "invalid" | "cancelled" | "view-only" | AuthFailure;

/** 앱 서버를 호출하다 난 오류의 이유. 인증에서 막혔으면 그 이유이고, 그 밖에는 닿지 않은 것이다 */
export const failureOf = (error: unknown): AppFailure => (error instanceof AppAuthError ? error.reason : "unreachable");

/**
 * 앱 서버의 도구 목록. 인증에서 막히면 그 이유를 돌려준다(실물 턴은 연결하지 않은 앱을 모델에 넘기지 않는다).
 *
 * ⚠ 스토어의 목록으로 설치한 앱이면 보류한 도구를 뺀다(7c-4, `app-tool-filter.ts`).
 */
export const appToolList = async (app: AppManifest, config: KernelConfig): Promise<AppResult<ReadonlyArray<AppToolInfo>>> =>
{
    const shown = await toolFilterOf(app, config);

    return withClient(app, config, async (client): Promise<AppResult<ReadonlyArray<AppToolInfo>>> => ({
        ok: true,
        value: (await listAllTools(client)).filter((tool) => shown === undefined || shown(tool.name)).map((tool) => ({
            name: tool.name,
            ...(tool.description === undefined ? {} : { description: tool.description }),
            inputSchema: tool.inputSchema,
            ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
            ...(tool._meta === undefined ? {} : { meta: tool._meta }),
            ...("securitySchemes" in tool ? { securitySchemes: tool.securitySchemes } : {}),
        })),
    })).catch((error: unknown) => ({ ok: false, reason: failureOf(error) }));
};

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

/** 앱 서버에서 화면 프레임(`ui://` 리소스)을 읽는다 */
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
 * 화면이 호출한 도구를 그 앱의 서버로 넘긴다. 모델을 지나지 않는다.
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

    const connection = await toolConnection(app, config);

    try
    {
        return await withClient(app, config, async (client): Promise<AppResult<unknown>> =>
        {
            const shown = await toolFilterOf(app, config);
            const tool = (await listAllTools(client)).find((found) => found.name === name && (shown === undefined || shown(found.name)));

            if (tool === undefined)
            {
                return { ok: false, reason: "not-found" };
            }

            // ⚠ 워크플로의 코드는 모델이 짠 것이라 모델이 보는 도구만 부른다. 화면에서만 부르는 도구(`visibility: ["app"]`)는 막는다
            if (options.caller === "workflow" ? !modelVisible(tool._meta) : !widgetCallable(tool._meta))
            {
                return { ok: false, reason: "forbidden" };
            }

            const schemes = securitySchemesOf({ ...("securitySchemes" in tool ? { securitySchemes: tool.securitySchemes } : {}), meta: tool._meta });
            const access = toolAccess(schemes, connection, name);

            if (access === "connect")
            {
                return { ok: false, reason: "auth-required" };
            }

            // ⚠ 범위가 모자란 도구는 앱에 보내지 않는다. 적은 범위가 모자라면 그 범위를 적어 「권한 더 받기」를 세우고, 이미 막힌 도구는 다시 적지 않는다
            if (access === "scope")
            {
                const declared = schemes?.oauth2?.join(" ");

                if (declared !== undefined && declared !== "")
                {
                    await noteScopeShortfall(app, config, { scope: declared });
                }

                return { ok: false, reason: "insufficient-scope" };
            }

            const prepared = options.prepare === undefined ? args : await options.prepare(tool._meta, args);

            if (prepared === undefined)
            {
                return { ok: false, reason: "invalid" };
            }

            const called = await client.callTool({ name, arguments: { ...prepared }, _meta: { ...meta } }, { ...requestOptions(options), toolDefinition: tool })
                .then((value) => ({ value, challenge: resultChallenge(value) }), (error: unknown) =>
                {
                    // ⚠ 전송의 403 `insufficient_scope` 도 이 도구의 것이다. 그 도구만 막게 이름과 함께 적는다
                    const scoped = scopeChallengeOf(error);

                    if (scoped === undefined)
                    {
                        throw error;
                    }

                    return { value: undefined, challenge: scoped };
                });

            return called.challenge === undefined ? { ok: true, value: called.value } : { ok: false, reason: await settleChallenge(app, config, called.challenge, connection.connected, name) };
        });
    }
    catch (error)
    {
        return { ok: false, reason: options.signal?.aborted === true ? "cancelled" : failureOf(error) };
    }
};
