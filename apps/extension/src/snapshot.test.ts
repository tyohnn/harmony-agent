import { describe, expect, it } from "vitest";

import { axNodesOf, connectionIssue, pageOfSnapshot, snapshotText, TabRefs, type AxNode } from "./snapshot";

/**
 * 확장이 페이지를 읽어 에이전트에게 넘기는 텍스트(2026-11-09). CDP 의 접근성 트리를 줄로 옮기고, 누를 수 있는 것에 ref 를 단다.
 */
const node = (id: string, role: string, name: string, extra: Partial<AxNode> = {}): AxNode =>
    ({ nodeId: id, role: { value: role }, name: { value: name }, ...extra });

describe("페이지의 텍스트", () =>
{
    it("누르거나 적을 수 있는 요소에만 e 번호를 달고, 번호는 그 요소의 DOM 노드를 가리킨다", () =>
    {
        const tree: ReadonlyArray<AxNode> = [
            node("1", "RootWebArea", "받은편지함", { childIds: ["2", "3", "4"] }),
            node("2", "heading", "메일", { backendDOMNodeId: 10 }),
            node("3", "button", "보내기", { backendDOMNodeId: 11 }),
            node("4", "textbox", "검색", { backendDOMNodeId: 12 }),
        ];
        const read = snapshotText(tree, { interactive: false });

        expect(read.text).toBe(["- RootWebArea \"받은편지함\"", "  - heading \"메일\"", "  - button \"보내기\" [ref=e1]", "  - textbox \"검색\" [ref=e2]"].join("\n"));
        expect(read.refs).toEqual({ e1: 11, e2: 12 });
    });

    it("interactive 면 누르거나 적을 수 있는 줄만 남기고, 무시된 노드와 이름 없는 일반 노드는 담지 않는다", () =>
    {
        const tree: ReadonlyArray<AxNode> = [
            node("1", "RootWebArea", "쪽", { childIds: ["2", "3", "5"] }),
            node("2", "generic", "", { childIds: ["4"] }),
            node("3", "link", "숨김", { ignored: true, backendDOMNodeId: 20 }),
            node("4", "link", "더 보기", { backendDOMNodeId: 21 }),
            node("5", "paragraph", "안내", {}),
        ];

        expect(snapshotText(tree, { interactive: true }).text).toBe("- link \"더 보기\" [ref=e1]");
        expect(snapshotText(tree, { interactive: false }).text).toBe(["- RootWebArea \"쪽\"", "  - link \"더 보기\" [ref=e1]", "  - paragraph \"안내\""].join("\n"));
    });
});

describe("접근성 트리 읽기", () =>
{
    it("CDP 의 답에서 쓰는 칸만 읽고 모양이 다른 노드는 버린다", () =>
    {
        const read = axNodesOf({ nodes: [
            { nodeId: "1", role: { type: "role", value: "button" }, name: { value: "보내기" }, backendDOMNodeId: 7, childIds: ["2", 3] },
            { role: { value: "link" } },
            "깨진 노드",
        ] });

        expect(read).toEqual([{ nodeId: "1", role: { value: "button" }, name: { value: "보내기" }, backendDOMNodeId: 7, childIds: ["2"] }]);
        expect(axNodesOf(null)).toEqual([]);
    });
});

describe("탭 번호", () =>
{
    it("탭마다 t1 · t2 꼴의 번호를 한 번만 짓고, 닫은 탭의 번호는 다시 쓰지 않는다", () =>
    {
        const refs = new TabRefs();

        expect(refs.of(101)).toBe("t1");
        expect(refs.of(205)).toBe("t2");
        expect(refs.of(101)).toBe("t1");
        expect(refs.tabOf("t2")).toBe(205);
        refs.forget(205);
        expect(refs.tabOf("t2")).toBeUndefined();
        expect(refs.of(300)).toBe("t3");
    });
});

describe("셸의 주소", () =>
{
    it("https 와 내 컴퓨터의 http 만 받는다 — 키가 평문으로 바깥에 나가지 않게 한다", () =>
    {
        expect(connectionIssue("https://os-playground-alpha.vercel.app")).toBeUndefined();
        expect(connectionIssue("http://localhost:3800")).toBeUndefined();
        expect(connectionIssue("http://127.0.0.1:3800")).toBeUndefined();
        expect(connectionIssue("http://example.com")).toBeDefined();
        expect(connectionIssue("ftp://example.com")).toBeDefined();
        expect(connectionIssue("주소 아님")).toBeDefined();
    });
});

describe("긴 페이지 나눠 읽기", () =>
{
    const page = Array.from({ length: 100 }, (_, index) => `- link "항목 ${String(index + 1)}"`).join("\n");

    it("한도 안에서 앞줄부터 담고, 잘렸으면 전체 줄 수와 이어 읽을 offset 을 알린다", () =>
    {
        const read = pageOfSnapshot(page, { limit: 200 });

        expect(read.from).toBe(0);
        expect(read.to).toBeGreaterThan(0);
        expect(read.to).toBeLessThan(100);
        expect(read.total).toBe(100);
        expect(read.text.split("\n").slice(0, read.to).join("\n").length).toBeLessThanOrEqual(200);
        expect(read.text).toContain(`offset: ${String(read.to)}`);
    });

    it("offset 에서 이어 읽고, 끝까지 실었으면 잘렸다고 하지 않는다", () =>
    {
        const read = pageOfSnapshot(page, { offset: 95, limit: 10_000 });

        expect(read.text.startsWith("- link \"항목 96\"")).toBe(true);
        expect(read.to).toBe(100);
        expect(read.text).not.toContain("offset:");
        expect(pageOfSnapshot(page, { offset: 500, limit: 10_000 }).text).toContain("쪽이 100줄이라");
    });

    it("find 는 그 텍스트가 든 줄과 앞뒤 두 줄을 offset 과 같은 줄 번호(0부터)와 함께 담고, 대소문자를 가리지 않으며, 없으면 없다고 한다", () =>
    {
        const read = pageOfSnapshot(page, { find: "항목 50\"", limit: 10_000 });

        expect(read.text).toContain("49: - link \"항목 50\"");
        expect(read.text).toContain("47: - link \"항목 48\"");
        expect(read.text).toContain("51: - link \"항목 52\"");
        expect(read.text).not.toContain("항목 53\"");
        expect(pageOfSnapshot("- button \"Send\"", { find: "send", limit: 100 }).text).toContain("0: - button \"Send\"");
        expect(pageOfSnapshot(page, { find: "없는 텍스트", limit: 10_000 }).text).toContain("「없는 텍스트」이 든 줄이 없어요");
    });

    it("한 줄이 한도보다 길어도 그 줄을 잘라 담는다 — 빈 답으로 같은 위치를 되풀이하지 않게 한다", () =>
    {
        const read = pageOfSnapshot(`- paragraph "${"가".repeat(500)}"\n- link "다음"`, { limit: 100 });

        expect(read.to).toBe(1);
        expect(read.text.length).toBeGreaterThan(50);
    });
});
