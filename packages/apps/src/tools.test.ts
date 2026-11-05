import { describe, expect, it } from "vitest";

import { appToolName, appToolOf } from "./tools";

describe("앱의 도구 이름", () =>
{
    it("클로드 코드가 붙인 도구 이름(mcp__<서버>__<도구>)에서 앱 번호와 도구를 꺼낸다", () =>
    {
        expect(appToolOf("mcp__sample-todo__add_card")).toEqual({ appId: "sample-todo", tool: "add_card" });
        expect(appToolOf("mcp__sample-todo__list__all")).toEqual({ appId: "sample-todo", tool: "list__all" });
    });

    it("MCP 도구가 아니면 앱의 도구가 아니다", () =>
    {
        expect(appToolOf("Bash")).toBeUndefined();
        expect(appToolOf("mcp__sample-todo")).toBeUndefined();
    });

    it("앱 번호와 도구로 클로드 코드가 쓰는 이름을 만든다", () =>
    {
        expect(appToolName("sample-todo", "add_card")).toBe("mcp__sample-todo__add_card");
    });
});
