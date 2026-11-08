import { describe, expect, it } from "vitest";

import { changesForGroup, groupLabel, groupPolicy, groupTools, limitOfServer, withPolicies } from "./toolPermissions";

const tools = [
    { name: "search", title: "검색", annotations: { readOnlyHint: true } },
    { name: "fetch", annotations: { readOnlyHint: true } },
    { name: "create_page", title: "페이지 만들기", annotations: { readOnlyHint: false } },
    { name: "delete_page" },
];

describe("도구 권한 묶음", () =>
{
    it("읽기 도구와 쓰기 도구를 가르고 힌트가 없는 도구는 쓰기로 둔다", () =>
    {
        const { read, write } = groupTools(tools);

        expect(read.map((tool) => tool.name)).toEqual(["search", "fetch"]);
        expect(write.map((tool) => tool.name)).toEqual(["create_page", "delete_page"]);
    });

    it("묶음의 이름은 종류와 수를 적는다", () =>
    {
        expect(groupLabel("read", 16)).toBe("읽기 도구 16");
        expect(groupLabel("write", 14)).toBe("쓰기 · 지우기 도구 14");
    });

    it("정하지 않은 도구는 읽기를 늘 허용, 쓰기를 승인 필요로 보여 묶음이 하나의 값이면 그 값이다", () =>
    {
        const { read, write } = groupTools(tools);

        expect(groupPolicy("read", read, {})).toBe("allow");
        expect(groupPolicy("write", write, {})).toBe("ask");
    });

    it("묶음 안에서 값이 갈리면 사용자 지정(mixed)이다", () =>
    {
        const { write } = groupTools(tools);

        expect(groupPolicy("write", write, { delete_page: "block" })).toBe("mixed");
        expect(groupPolicy("write", write, { delete_page: "block", create_page: "block" })).toBe("block");
    });

    it("묶음 전체를 바꾸면 도구마다 그 정책을 직접 적는다", () =>
    {
        const { write } = groupTools(tools);

        expect(changesForGroup(write, "block")).toEqual([{ tool: "create_page", policy: "block" }, { tool: "delete_page", policy: "block" }]);
    });

    it("정책 바꿈을 지금 정책에 겹쳐 새 모음을 만든다. 정책이 없는 줄은 지운다", () =>
    {
        expect(withPolicies({ a: "ask", b: "block" }, [{ tool: "a", policy: "allow" }, { tool: "b" }, { tool: "c", policy: "ask" }])).toEqual({ a: "allow", c: "ask" });
    });
});

describe("에이전트의 MCP 서버와 조직 한계", () =>
{
    const apps = [{ appId: "notion", url: "https://mcp.notion.com/mcp", policies: { create_page: "ask", delete_page: "block", search: "allow" } as const }];

    it("서버 이름이 앱 번호이거나 서버 주소가 같으면 그 커넥터의 한계를 쓴다", () =>
    {
        expect(limitOfServer(apps, { name: "notion", url: "https://elsewhere.example/mcp" })).toEqual({ ask: 1, block: 1 });
        expect(limitOfServer(apps, { name: "docs", url: "https://mcp.notion.com/mcp" })).toEqual({ ask: 1, block: 1 });
    });

    it("짝인 커넥터가 없으면 한계도 없다", () =>
    {
        expect(limitOfServer(apps, { name: "linear", url: "https://mcp.linear.app/mcp" })).toBeUndefined();
        expect(limitOfServer([], { name: "notion", url: "https://x" })).toBeUndefined();
    });
});
