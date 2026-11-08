import { orgLimitOf, shownToolPolicy, toolKind, type OrgLimit, type ToolHints, type ToolKind, type ToolPermissionChange, type ToolPolicy } from "@os-playground/apps";

/**
 * 커넥터 도구 권한 화면의 순수 규칙(2026-11-08). 도구를 읽기 · 쓰기 묶음으로 가르고, 묶음의 한 값(없으면 사용자 지정)과 묶음 전체를 바꾸는 줄을 짓는다.
 *
 * ⚠ 정하지 않은 도구는 읽기를 「늘 허용」, 쓰기를 「승인 필요」로 보인다(`shownToolPolicy`). 묶음 전체를 바꾸면 도구마다 정책을 직접 적는다.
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

export const groupLabel = (kind: ToolKind, count: number): string => `${kind === "read" ? "읽기 도구" : "쓰기 · 지우기 도구"} ${count}`;

/** 묶음의 값. 모두 같으면 그 값이고 갈리면 `mixed`. 도구가 없으면 그 종류의 기본값이다 */
export const groupPolicy = (kind: ToolKind, tools: ReadonlyArray<PermissionTool>, policies: Policies): ToolPolicy | "mixed" =>
{
    const shown = new Set(tools.map((tool) => shownToolPolicy(kind, Object.hasOwn(policies, tool.name) ? policies[tool.name] : undefined)));
    const only = [...shown];

    return only.length === 1 ? (only[0] ?? "mixed") : only.length === 0 ? shownToolPolicy(kind, undefined) : "mixed";
};

export const changesForGroup = (tools: ReadonlyArray<PermissionTool>, policy: ToolPolicy): ReadonlyArray<ToolPermissionChange> =>
    tools.map((tool) => ({ tool: tool.name, policy }));

/** 정책 바꿈을 지금 정책에 겹친 새 모음. 정책이 없는 줄은 지운다 */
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
 * 에이전트의 MCP 서버 줄에 보일 조직 한계. 서버 이름이 앱 번호이거나 서버 주소가 같은 설치한 커넥터가 짝이고, 짝이 없으면 한계도 없다.
 */
export const limitOfServer = (apps: ReadonlyArray<{ readonly appId: string; readonly url: string; readonly policies: Policies }>, server: { readonly name: string; readonly url: string }): OrgLimit | undefined =>
{
    const found = apps.find((app) => app.appId === server.name || app.url === server.url);

    return found === undefined ? undefined : orgLimitOf(found.policies);
};
