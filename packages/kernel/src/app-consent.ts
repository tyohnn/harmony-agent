import { randomUUID } from "node:crypto";

import { chosenPermissions, consentItems, effectivePermissions, grantedApp, type AppCall, type AppGrant, type AppManifest, type AppPermission, type ConsentItem, type InstallationSource, type ManifestResult, type NewAppCall } from "@os-playground/apps";

import { getApp, installApp, type AppResult } from "./apps";
import { appOwnerOf, ensureTenant, type KernelConfig } from "./config";
import { myInstallation } from "./installations";

/**
 * 설치할 때의 동의와 앱이 한 일의 기록(9단계). 동의의 규칙은 `@os-playground/apps` 의 `consent.ts` 가, 기록의 모양은 `audit.ts` 가 정한다.
 *
 * ⚠ **앱이 가진 권한은 호출할 때마다 DB 의 동의로 다시 셈한다**(`withGrants`). 키에는 권한을 싣지 않으므로 동의를 거두면 다음 부름부터 막힌다.
 * ⚠ **동의는 (조직, 사람, 앱)마다 하나다**(2026-11-18). 그 사람은 이 부름의 실행 주체(`appOwnerOf`)다: 앱을 추가하고 연결하는 사람이 허용을 누르고, 턴과
 *    앱의 부름은 그 턴의 실행 주체의 동의로만 셈한다. 다른 사람의 동의는 내 턴에 쓰이지 않는다. 실행 주체가 없으면 동의도 없다.
 * ⚠ 앱을 빼면 그 사람의 동의도 삭제한다(`removeApp`). 같은 번호로 다시 추가하면 처음부터 동의받는다.
 * ⚠ 매니페스트만 보낸 설치(7 · 8단계의 API)는 동의를 적지 않는다. 그 앱은 7 · 8단계에 허용하던 권한만 갖는다.
 */
export const appGrantOf = async (appId: string, config: KernelConfig): Promise<AppGrant | undefined> =>
{
    const owner = appOwnerOf(config);

    return owner === undefined ? undefined : config.store.getAppGrant(config.tenantId, owner, appId);
};

/** 앱이 지금 가진 권한. 매니페스트가 청한 것 가운데 동의한 것이다 */
export const grantedPermissions = async (app: Pick<AppManifest, "id" | "permissions">, config: KernelConfig): Promise<ReadonlyArray<AppPermission>> =>
    effectivePermissions(app.permissions, await appGrantOf(app.id, config));

/** 앱 여럿이 지금 가진 권한. 동의는 한 번만 읽고, 앱 번호마다 `grantedPermissions` 와 같은 셈을 한다(목록 화면이 쓴다) */
export const grantedPermissionsOf = async (apps: ReadonlyArray<Pick<AppManifest, "id" | "permissions">>, config: KernelConfig): Promise<Readonly<Record<string, ReadonlyArray<AppPermission>>>> =>
{
    const owner = appOwnerOf(config);
    const grants = new Map((owner === undefined ? [] : await config.store.listAppGrants(config.tenantId, owner)).map((grant) => [grant.appId, grant]));

    return Object.fromEntries(apps.map((app) => [app.id, effectivePermissions(app.permissions, grants.get(app.id))]));
};

/** 매니페스트의 권한을 지금 가진 권한으로 바꾼 앱. 읽기 범위와 실행하기 판정이 이 앱을 본다 */
export const withGrants = async <T extends Pick<AppManifest, "id" | "permissions">>(app: T, config: KernelConfig): Promise<T> =>
    grantedApp(app, await appGrantOf(app.id, config));

export type ConsentInstall =
    | { readonly ok: true; readonly manifest: AppManifest; readonly grant: AppGrant }
    | Extract<ManifestResult, { readonly ok: false }>;

/** 사람이 동의 화면에서 켠 권한과 함께 앱을 설치한다. 청하지 않은 권한은 켜도 버린다 */
export const installWithConsent = async (input: unknown, chosen: ReadonlyArray<string>, config: KernelConfig, now: Date = new Date(), source?: Exclude<InstallationSource, { readonly kind: "org" }>, shareConversations?: boolean): Promise<ConsentInstall> =>
{
    const installed = await installApp(input, config, now, source);
    const owner = appOwnerOf(config);

    if (!installed.ok)
    {
        return installed;
    }

    // ⚠ `installApp` 이 사람 없는 부름을 이미 거절했다. 타입이 그것을 모르므로 같은 답을 한 번 더 둔다
    if (owner === undefined)
    {
        return { ok: false, reason: "앱은 사람만 추가할 수 있어요." };
    }

    await ensureTenant(config);

    const grant = await config.store.saveAppGrant(config.tenantId, {
        userId: owner,
        appId: installed.manifest.id,
        permissions: chosenPermissions(installed.manifest.permissions, chosen),
        ...(shareConversations === undefined ? {} : { shareConversations }),
        now: now.toISOString(),
    });

    return { ok: true, manifest: installed.manifest, grant };
};

/** 내가 추가한 앱의 내 동의를 고친다. 거둔 권한은 이미 나간 키로 호출한 다음 요청부터 막힌다. 추가하지 않은 앱은 `undefined` 다 */
export const setAppGrant = async (appId: string, chosen: ReadonlyArray<string>, config: KernelConfig, now: Date = new Date(), shareConversations?: boolean): Promise<AppGrant | undefined> =>
{
    const app = await getApp(appId, config);
    const owner = appOwnerOf(config);

    if (app === undefined || owner === undefined)
    {
        return undefined;
    }

    await ensureTenant(config);

    return config.store.saveAppGrant(config.tenantId, {
        userId: owner,
        appId,
        permissions: chosenPermissions(app.permissions, chosen),
        ...(shareConversations === undefined ? {} : { shareConversations }),
        now: now.toISOString(),
    });
};

export interface AppConsent
{
    readonly app: AppManifest;
    /** 지금 가진 권한 */
    readonly granted: ReadonlyArray<AppPermission>;
    /** 동의 화면의 줄. 청한 권한마다 하나이고, 지금 가진 것이 켜져 있다 */
    readonly items: ReadonlyArray<ConsentItem>;
    /** 동의를 적은 적이 있는가. 없으면 7 · 8단계에 허용하던 권한만 갖는다 */
    readonly recorded: boolean;
    /** 개발자에게 대화 공유를 켰는가(7d-3) */
    readonly shareConversations: boolean;
    /** 대화를 공유할 개발자가 있는가. 스토어의 목록으로 설치한 앱만 그렇다 */
    readonly shareable: boolean;
}

/** 설치한 앱의 동의 화면. 설치하지 않은 앱은 `undefined` 다 */
export const appConsent = async (appId: string, config: KernelConfig): Promise<AppConsent | undefined> =>
{
    const app = await getApp(appId, config);

    if (app === undefined)
    {
        return undefined;
    }

    const grant = await appGrantOf(appId, config);
    const granted = effectivePermissions(app.permissions, grant);

    const installation = await myInstallation(appId, config);

    return {
        app,
        granted,
        items: consentItems(app, { permissions: granted }, "manage"),
        recorded: grant !== undefined,
        shareConversations: grant?.shareConversations ?? false,
        shareable: installation?.source?.kind === "listing",
    };
};

/** 앱을 뺄 때 그 사람(실행 주체)의 동의를 삭제한다 */
export const forgetAppGrant = async (appId: string, config: KernelConfig): Promise<boolean> =>
{
    const owner = appOwnerOf(config);

    return owner !== undefined && config.store.deleteAppGrant(config.tenantId, owner, appId);
};

/** 앱이 한 일을 한 줄 남긴다. 기록이 실패해도 앱의 부름은 막지 않는다. 테넌트는 DB 를 넣을 때(`installStore`) 이미 섰다 */
export const auditAppCall = async (call: Omit<NewAppCall, "id" | "at">, config: KernelConfig, now: Date = new Date()): Promise<void> =>
{
    try
    {
        await config.store.recordAppCall(config.tenantId, { ...call, id: randomUUID(), at: now.toISOString() });
    }
    catch (error: unknown)
    {
        console.error(`[kernel] 앱이 한 일을 적지 못했어요(${call.appId} · ${call.api})`, error);
    }
};

/** 앱이 한 일. 최근 것이 앞이다. 조직의 사람이 그 앱이 무엇을 했는지 본다 */
export const appCalls = async (appId: string, config: KernelConfig, limit = 100): Promise<ReadonlyArray<AppCall>> =>
    config.store.listAppCalls(config.tenantId, { appId, limit });

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * 화면이 호출한 앱의 도구를 앱이 한 일(`widget.tool`)로 남긴다. 도구가 오류로 답했으면 `outcome: error` 를 함께 남긴다.
 * 모델이 호출한 도구는 세션의 이벤트에 이미 있어서 남기지 않는다. 화면이 보낸 세션 번호는 DB 에 있을 때만 적는다.
 */
export const auditWidgetTool = async (appId: string, sessionId: string | undefined, tool: string, result: AppResult<unknown>, config: KernelConfig, now: Date = new Date()): Promise<void> =>
{
    if (!result.ok && result.reason === "missing-app")
    {
        return;
    }

    const session = sessionId === undefined ? undefined : await config.store.getSession(config.tenantId, sessionId);
    const status = result.ok ? 200 : result.reason === "forbidden" ? 403 : result.reason === "not-found" ? 404 : 502;
    const errored = result.ok && isRecord(result.value) && result.value.isError === true;

    await auditAppCall({
        appId,
        api: "widget.tool",
        status,
        ...(session === undefined ? {} : { sessionId: session.id }),
        ...(session?.instanceId === undefined ? {} : { deploymentId: session.instanceId }),
        detail: { tool, ...(errored ? { outcome: "error" } : {}) },
    }, config, now);
};
