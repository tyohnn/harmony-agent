import { appDefaultOf, appToolChoiceOf, type DeploymentToolPermissions, type ToolChoice } from "@os-playground/agents";

/**
 * 배포된 에이전트의 「도구 권한」 탭의 순수 규칙(2026-11-18). 앱 통째 메뉴에 보일 값을 정한다.
 *
 * ⚠ 앱 통째 메뉴는 그 앱의 도구가 모두 같은 값이면 그 값, 하나라도 다르면 「섞여 있음」이다. 도구 목록을 읽지 못한 앱은 앱 통째 기본값이다.
 */
export const appMenuValue = (permissions: DeploymentToolPermissions, appId: string, tools: ReadonlyArray<string>): ToolChoice | "mixed" =>
{
    const fallback = appDefaultOf(permissions, appId);
    const values = new Set(tools.map((tool) => appToolChoiceOf(permissions, appId, tool)));

    if (values.size === 0)
    {
        return fallback;
    }

    return values.size === 1 ? ([...values][0] ?? fallback) : "mixed";
};
