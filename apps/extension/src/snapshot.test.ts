import { describe, expect, it } from "vitest";

import { axNodesOf, connectionIssue, snapshotText, TabRefs, type AxNode } from "./snapshot";

/**
 * 확장이 쪽을 읽어 에이전트에게 넘기는 글(2026-11-09). CDP 의 접근성 트리를 줄로 옮기고, 누를 수 있는 것에 ref 를 단다.
 */
const node = (id: string, role: string, name: string, extra: Partial<AxNode> = {}): AxNode =>
    ({ nodeId: id, role: { value: role }, name: { value: name }, ...extra });

describe("쪽의 글", () =>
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

    it("interactive 면 누르거나 적을 수 있는 줄만 남기고, 무시된 노드와 이름 없는 일반 노드는 싣지 않는다", () =>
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

describe("창의 주소", () =>
{
    it("https 와 내 컴퓨터의 http 만 받는다 — 열쇠가 평문으로 바깥에 나가지 않게 한다", () =>
    {
        expect(connectionIssue("https://os-playground-alpha.vercel.app")).toBeUndefined();
        expect(connectionIssue("http://localhost:3800")).toBeUndefined();
        expect(connectionIssue("http://127.0.0.1:3800")).toBeUndefined();
        expect(connectionIssue("http://example.com")).toBeDefined();
        expect(connectionIssue("ftp://example.com")).toBeDefined();
        expect(connectionIssue("주소 아님")).toBeDefined();
    });
});
