import { describe, expect, it } from "vitest";

import type { ConnectionInfo } from "@/components/apps/connection";

import { addedLabel, headerStatus, sideFields, TOOL_CHIP_LIMIT, visibleTools, type SideInput } from "./connector-detail";

const notion: SideInput["connector"] = {
    name: "노션",
    url: "https://mcp.notion.com/mcp",
    owner: { kind: "platform" },
    category: "문서",
    docsUrl: "https://developers.notion.com/guides/mcp/get-started-with-mcp",
    createdAt: "2025-11-20T03:00:00.000Z",
};

const input = (override: Partial<SideInput> = {}): SideInput => ({ connector: notion, methods: ["oauth"], tools: [{ widget: false }], users: [], ...override });
const keys = (side: SideInput): ReadonlyArray<string> => sideFields(side).map((field) => field.key);

const on: ConnectionInfo = { state: "connected", protected: true };
const off: ConnectionInfo = { state: "not-connected", protected: true };
const broken: ConnectionInfo = { state: "needs-reconnect", protected: true, reason: "expired" };
const open: ConnectionInfo = { state: "not-connected", protected: false };

describe("커넥터 상세의 옆 정보", () =>
{
    it("옆 정보는 값이 없는 칸을 내지 않는다", () =>
    {
        const bare = input({ connector: { name: "내 앱", url: "https://example.com/mcp", owner: { kind: "publisher" } }, methods: [], tools: undefined });

        expect(keys(bare)).toEqual(["publisher", "login", "url"]);
        expect(keys(input({ tools: [{ widget: true }] }))).toEqual(["publisher", "categories", "capability", "login", "url", "added", "learn"]);
    });

    it("만든 곳은 플랫폼이면 서비스 이름에 문서 출처의 링크를 달고 내 조직이면 링크 없이 내 조직이다", () =>
    {
        expect(sideFields(input()).find((field) => field.key === "publisher")?.value).toEqual({ kind: "link", text: "노션", href: "https://developers.notion.com" });
        expect(sideFields(input({ connector: { ...notion, owner: { kind: "publisher" } } })).find((field) => field.key === "publisher")?.value).toEqual({ kind: "text", text: "내 조직" });
    });

    it("카테고리 칩은 주제 별칭 표에서 최대 셋이고 표에 없으면 원래 텍스트 하나다", () =>
    {
        expect(sideFields(input()).find((field) => field.key === "categories")?.value).toEqual({ kind: "chips", chips: ["노트 및 메모리", "파일 및 문서", "참고 문서"] });
        expect(sideFields(input({ connector: { ...notion, category: "음악" } })).find((field) => field.key === "categories")?.value).toEqual({ kind: "chips", chips: ["음악"] });
    });

    it("기능 칸은 화면이 있는 도구가 하나라도 있을 때만 「채팅 내 UI」 를 낸다", () =>
    {
        expect(keys(input({ tools: [{ widget: false }, { widget: false }] }))).not.toContain("capability");
        expect(keys(input({ tools: undefined }))).not.toContain("capability");
        expect(sideFields(input({ tools: [{ widget: false }, { widget: true }] })).find((field) => field.key === "capability")?.value).toEqual({ kind: "text", text: "채팅 내 UI" });
    });

    it("로그인 칸은 연결 방식이 있으면 필요, 없으면 필요 없음이다", () =>
    {
        expect(sideFields(input({ methods: ["oauth", "api_key"] })).find((field) => field.key === "login")?.value).toEqual({ kind: "text", text: "필요" });
        expect(sideFields(input({ methods: [] })).find((field) => field.key === "login")?.value).toEqual({ kind: "text", text: "필요 없음" });
    });

    it("지원과 개인정보 링크는 만들지 않고 더 알아보기에는 문서만 선다", () =>
    {
        expect(sideFields(input()).find((field) => field.key === "learn")?.value).toEqual({ kind: "links", links: [{ text: "문서", href: "https://developers.notion.com/guides/mcp/get-started-with-mcp" }] });
    });

    it("추가한 날은 연과 월만 한국어로 적는다", () =>
    {
        expect(addedLabel("2025-11-20T03:00:00.000Z")).toBe("2025년 11월");
        expect(addedLabel("2026-01-01T00:00:00.000Z")).toBe("2026년 1월");
        expect(addedLabel("어제")).toBeUndefined();
        expect(addedLabel(undefined)).toBeUndefined();
    });

    it("이 커넥터를 쓰는 에이전트가 있을 때만 그 칸을 낸다", () =>
    {
        expect(keys(input())).not.toContain("users");
        expect(keys(input({ users: [{ id: "a1", name: "비서" }] }))).toContain("users");
    });
});

describe("커넥터 상세의 도구 칩", () =>
{
    const tools = (count: number): ReadonlyArray<{ readonly name: string }> => Array.from({ length: count }, (_, index) => ({ name: `tool-${index}` }));

    it("도구 칩은 처음 열여덟 개만 보이고 모두 보기를 누르면 전부 보인다", () =>
    {
        expect(TOOL_CHIP_LIMIT).toBe(18);
        expect(visibleTools(tools(30), false)).toMatchObject({ shown: expect.arrayContaining([]), hidden: 12 });
        expect(visibleTools(tools(30), false).shown).toHaveLength(18);
        expect(visibleTools(tools(30), true)).toMatchObject({ hidden: 0 });
        expect(visibleTools(tools(30), true).shown).toHaveLength(30);
    });

    it("도구가 열여덟 개 이하면 모두 보기를 내지 않는다", () =>
    {
        expect(visibleTools(tools(18), false).hidden).toBe(0);
    });
});

describe("커넥터 상태 버튼", () =>
{
    it("커넥터 상태 버튼은 설치 전 · 연결됨 · 안 붙음 · 끊김에 따라 다른 문구와 동작을 낸다", () =>
    {
        expect(headerStatus(false, [])).toEqual({ kind: "install", label: "설치하기" });
        expect(headerStatus(true, [{ appId: "notion", info: on }])).toEqual({ kind: "connected", label: "연결됨" });
        expect(headerStatus(true, [{ appId: "notion", info: off }])).toEqual({ kind: "connect", label: "연결하기", appId: "notion" });
        expect(headerStatus(true, [{ appId: "notion", info: broken }])).toEqual({ kind: "reconnect", label: "다시 연결하기", appId: "notion" });
    });

    it("연결할 것이 없거나 상태를 읽지 못한 연결은 연결됨으로 본다", () =>
    {
        expect(headerStatus(true, [{ appId: "notion", info: open }]).kind).toBe("connected");
        expect(headerStatus(true, [{ appId: "notion", info: undefined }]).kind).toBe("connected");
    });

    it("연결이 여럿이면 끊긴 연결을 먼저, 안 붙은 연결을 다음에 가리킨다", () =>
    {
        expect(headerStatus(true, [{ appId: "a", info: off }, { appId: "b", info: broken }])).toMatchObject({ kind: "reconnect", appId: "b" });
        expect(headerStatus(true, [{ appId: "a", info: on }, { appId: "b", info: off }])).toMatchObject({ kind: "connect", appId: "b" });
        expect(headerStatus(true, [{ appId: "a", info: on }, { appId: "b", info: on }]).kind).toBe("connected");
    });
});
