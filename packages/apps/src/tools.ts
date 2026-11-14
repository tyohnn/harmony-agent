/**
 * 앱의 도구 이름. 클로드 코드는 MCP 서버의 도구를 `mcp__<서버 이름>__<도구 이름>` 으로 호출하고, 커널은 앱 번호를 서버 이름으로 넘긴다.
 *
 * ⚠ 앱 번호에는 밑줄이 없으므로(`manifest.ts`) 첫 `__` 뒤가 도구 이름이다. 도구 이름에는 밑줄이 둘 이어져도 된다.
 */
const PREFIX = "mcp__";

export interface AppTool
{
    readonly appId: string;
    readonly tool: string;
}

export const appToolOf = (name: string): AppTool | undefined =>
{
    if (!name.startsWith(PREFIX))
    {
        return undefined;
    }

    const rest = name.slice(PREFIX.length);
    const cut = rest.indexOf("__");

    return cut <= 0 || cut + 2 >= rest.length ? undefined : { appId: rest.slice(0, cut), tool: rest.slice(cut + 2) };
};

export const appToolName = (appId: string, tool: string): string => `${PREFIX}${appId}__${tool}`;
