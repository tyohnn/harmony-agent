import { canManageToolPermissions } from "@os-playground/agents";
import type { ToolPermissionChange, ToolPolicy } from "@os-playground/apps";

import { getApp } from "./apps";
import { personOf, type KernelConfig } from "./config";

/**
 * 커넥터의 도구 권한(2026-11-08). 조직의 소유자가 설치한 앱의 도구마다 항상 허용 · 승인 필요 · 막기를 정한다. 이것이 에이전트 정의의 도구 칸이 넘지
 * 못하는 위 한계다. 규칙은 도메인의 `tool-permission.ts` 가, 세션에 로드하는 일은 `app-turn.ts` 가 한다.
 *
 * ⚠ 읽는 것은 조직의 누구나 한다(에이전트 화면이 조직 한계를 보인다). 고치는 것은 소유자만이고, 설치하지 않은 앱은 고치지 않는다.
 * ⚠ 막은 도구는 `app-tool-filter.ts` 가 도구 목록 · 화면의 도구 호출하기 · 모델의 맥락에서 함께 거른다. 승인 필요는 PreToolUse 훅이 묻기로 돌려보낸다.
 */
export const TOOL_NAME_LIMIT = 200;

export const TOOL_CHANGE_LIMIT = 500;

export type ToolPolicies = Readonly<Record<string, ToolPolicy>>;

export type ToolPermissionResult =
    | { readonly ok: true; readonly policies: ToolPolicies }
    | { readonly ok: false; readonly reason: "forbidden" | "missing" | "invalid" };

const recordOf = (rows: ReadonlyArray<{ readonly tool: string; readonly policy: ToolPolicy }>): ToolPolicies =>
    Object.fromEntries(rows.map((row) => [row.tool, row.policy]));

/** 앱 하나의 정책. 정하지 않은 도구는 넣지 않는다 */
export const toolPermissionsOf = async (appId: string, config: KernelConfig): Promise<ToolPolicies> =>
    recordOf(await config.store.listToolPermissions(config.tenantId, appId));

/** 조직의 모든 앱의 정책을 앱 번호마다 묶는다. 에이전트 화면이 한 번에 읽는다 */
export const toolPermissionsOfTenant = async (config: KernelConfig): Promise<Readonly<Record<string, ToolPolicies>>> =>
{
    const rows = await config.store.listTenantToolPermissions(config.tenantId);
    const apps = new Set(rows.map((row) => row.appId));

    return Object.fromEntries([...apps].map((appId) => [appId, recordOf(rows.filter((row) => row.appId === appId))]));
};

/** 도구마다 정책을 적거나(`policy`) 삭제한다. 소유자만, 설치한 앱만. 바뀐 뒤의 그 앱의 정책을 돌려준다 */
export const changeToolPermissions = async (appId: string, changes: ReadonlyArray<ToolPermissionChange>, config: KernelConfig, now: Date = new Date()): Promise<ToolPermissionResult> =>
{
    if (!canManageToolPermissions(config.principal))
    {
        return { ok: false, reason: "forbidden" };
    }

    if ((await getApp(appId, config)) === undefined)
    {
        return { ok: false, reason: "missing" };
    }

    if (changes.length > TOOL_CHANGE_LIMIT || changes.some((change) => change.tool === "" || change.tool.length > TOOL_NAME_LIMIT))
    {
        return { ok: false, reason: "invalid" };
    }

    const saved = await config.store.changeToolPermissions(config.tenantId, appId, changes, now.toISOString(), personOf(config)?.userId);

    return { ok: true, policies: recordOf(saved) };
};
