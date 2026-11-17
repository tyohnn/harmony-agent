import { orgLimitOf, toolKind, type OrgLimit, type ToolHints, type ToolKind, type ToolPermissionChange, type ToolPolicy } from "@os-playground/apps";

/**
 * 커넥터 도구 권한 화면의 순수 규칙(2026-11-08). 도구를 읽기 · 쓰기 그룹으로 나누고, 그룹의 한 값(없으면 섞여 있음)과 그룹 전체를 바꾸는 줄을 짓는다.
 *
 * ⚠ **정하지 않은 도구는 어느 정책으로도 보이지 않는다.** 실제로 읽기는 묻지 않고 쓰기는 에이전트 설정과 세션의 권한 방식을 따르므로, 사람이 정한 것과 구별해 `unset` 으로 둔다.
 *    그룹 전체를 바꾸면 도구마다 정책을 직접 적고, 되돌리면 줄을 삭제한다.
 */
export interface PermissionTool
{
    readonly name: string;
    readonly title?: string;
    readonly annotations?: ToolHints;
}

export type Policies = Readonly<Record<string, ToolPolicy>>;

export const groupTools = <T extends PermissionTool>(tools: ReadonlyArray<T>): { readonly read: ReadonlyArray<T>; readonly write: ReadonlyArray<T> } => ({
    read: tools.filter((tool) => toolKind(tool) === "read"),
    write: tools.filter((tool) => toolKind(tool) === "write"),
});

export const groupLabel = (kind: ToolKind, count: number): string => `${kind === "read" ? "읽기 도구" : "쓰기 · 삭제 도구"} ${count}`;

/** 도구 하나가 정한 정책. 정하지 않았으면 `undefined` 다 */
export const storedPolicy = (policies: Policies, tool: string): ToolPolicy | undefined => (Object.hasOwn(policies, tool) ? policies[tool] : undefined);

/** 그룹의 값. 모두 정하지 않았으면 `unset`, 정한 값이 모두 같으면 그 값, 아니면 `mixed`(정한 것과 정하지 않은 것이 섞여도 `mixed`) */
export const groupPolicy = (tools: ReadonlyArray<PermissionTool>, policies: Policies): ToolPolicy | "unset" | "mixed" =>
{
    const values = new Set(tools.map((tool) => storedPolicy(policies, tool.name)));
    const only = [...values];

    return only.length === 0 ? "unset" : only.length === 1 ? (only[0] ?? "unset") : "mixed";
};

/** 그룹 전체를 바꾸는 요청. `policy` 를 비우면 줄을 삭제해 정하지 않은 상태로 되돌린다 */
export const changesForGroup = (tools: ReadonlyArray<PermissionTool>, policy?: ToolPolicy): ReadonlyArray<ToolPermissionChange> =>
    tools.map((tool) => (policy === undefined ? { tool: tool.name } : { tool: tool.name, policy }));

/** 정책 바꿈을 지금 정책에 겹친 새 모음. 정책이 없는 줄은 삭제한다 */
export const withPolicies = (policies: Policies, changes: ReadonlyArray<ToolPermissionChange>): Policies =>
{
    const next = new Map(Object.entries(policies));

    for (const change of changes)
    {
        if (change.policy === undefined)
        {
            next.delete(change.tool);
        }
        else
        {
            next.set(change.tool, change.policy);
        }
    }

    return Object.fromEntries(next);
};

/**
 * 에이전트의 MCP 서버 줄에 보일 조직 한계. 서버 이름이 앱 번호인 설치한 커넥터가 짝이고, 없으면 서버 주소가 같은 커넥터가 짝이다. 짝이 없으면 한계도 없다.
 *
 * ⚠ 이름이 먼저다. 같은 서버 주소로 여러 앱을 설치할 수 있어서, 주소로 먼저 찾으면 목록에서 앞선 다른 앱의 한계를 보인다.
 */
export const limitOfServer = (apps: ReadonlyArray<{ readonly appId: string; readonly url: string; readonly policies: Policies }>, server: { readonly name: string; readonly url: string }): OrgLimit | undefined =>
{
    const found = apps.find((app) => app.appId === server.name) ?? apps.find((app) => app.url === server.url);

    return found === undefined ? undefined : orgLimitOf(found.policies);
};
