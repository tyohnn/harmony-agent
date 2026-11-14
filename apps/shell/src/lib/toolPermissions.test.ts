import { describe, expect, it } from "vitest";

import { changesForGroup, groupLabel, groupPolicy, groupTools, limitOfServer, storedPolicy, withPolicies } from "./toolPermissions";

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

    it("패키지의 이름은 종류와 수를 적는다", () =>
    {
        expect(groupLabel("read", 16)).toBe("읽기 도구 16");
        expect(groupLabel("write", 14)).toBe("쓰기 · 삭제 도구 14");
    });

    it("정하지 않은 도구는 어느 정책으로도 보이지 않아 묶음도 정하지 않음이다", () =>
    {
        const { read, write } = groupTools(tools);

        expect(groupPolicy(read, {})).toBe("unset");
        expect(groupPolicy(write, {})).toBe("unset");
        expect(groupPolicy([], {})).toBe("unset");
    });

    it("정한 값이 모두 같으면 그 값이고, 갈리거나 정한 것과 정하지 않은 것이 섞이면 섞여 있음(mixed)이다", () =>
    {
        const { write } = groupTools(tools);

        expect(groupPolicy(write, { delete_page: "block", create_page: "block" })).toBe("block");
        expect(groupPolicy(write, { delete_page: "block", create_page: "ask" })).toBe("mixed");
        expect(groupPolicy(write, { delete_page: "block" })).toBe("mixed");
    });

    it("도구 하나의 정책은 정한 것만 읽고 정하지 않은 도구와 상속된 이름은 undefined 다", () =>
    {
        expect(storedPolicy({ a: "ask" }, "a")).toBe("ask");
        expect(storedPolicy({ a: "ask" }, "b")).toBeUndefined();
        expect(storedPolicy({}, "constructor")).toBeUndefined();
    });

    it("묶음을 정하지 않음으로 되돌리면 도구마다 정책 없는 줄을 보내 삭제한다", () =>
    {
        const { write } = groupTools(tools);

        expect(changesForGroup(write)).toEqual([{ tool: "create_page" }, { tool: "delete_page" }]);
    });

    it("묶음 전체를 바꾸면 도구마다 그 정책을 직접 적는다", () =>
    {
        const { write } = groupTools(tools);

        expect(changesForGroup(write, "block")).toEqual([{ tool: "create_page", policy: "block" }, { tool: "delete_page", policy: "block" }]);
    });

    it("정책 바꿈을 지금 정책에 겹쳐 새 모음을 만든다. 정책이 없는 줄은 삭제한다", () =>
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

    it("서버 이름이 앱 번호인 커넥터가 주소만 같은 커넥터보다 먼저다. 같은 서버를 여러 이름으로 설치해도 그 이름의 한계를 보인다", () =>
    {
        const shared = [
            { appId: "notes", url: "https://mcp.notion.com/mcp", policies: {} },
            ...apps,
        ];

        expect(limitOfServer(shared, { name: "notion", url: "https://mcp.notion.com/mcp" })).toEqual({ ask: 1, block: 1 });
    });

    it("짝인 커넥터가 없으면 한계도 없다", () =>
    {
        expect(limitOfServer(apps, { name: "linear", url: "https://mcp.linear.app/mcp" })).toBeUndefined();
        expect(limitOfServer([], { name: "notion", url: "https://x" })).toBeUndefined();
    });
});
