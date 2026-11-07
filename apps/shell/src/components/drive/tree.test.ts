import { describe, expect, it } from "vitest";

import { ancestors, buildTree, folderPaths, isMemoryFolder, nodeKey, nodeLabel, type DriveNode } from "./tree";

/** 나무를 「들여쓰기 + 이름(폴더는 /)」 줄로 편다. 단언을 눈으로 읽게 한다 */
const lines = (nodes: ReadonlyArray<DriveNode>, depth = 0): ReadonlyArray<string> =>
    nodes.flatMap((node) => [`${"  ".repeat(depth)}${node.name}${node.kind === "dir" ? "/" : ""}`, ...lines(node.children, depth + 1)]);

describe("파일 나무", () =>
{
    it("경로의 앞 조각을 폴더로 읽어 나무를 세운다", () =>
    {
        expect(lines(buildTree(["brief.md", "drafts/one.md", "drafts/research/notes.md"]))).toEqual([
            "drafts/",
            "  research/",
            "    notes.md",
            "  one.md",
            "brief.md",
        ]);
    });

    it("한 폴더 안에서는 폴더가 먼저, 그다음 파일이 이름 차례로 선다", () =>
    {
        expect(lines(buildTree(["b.md", "a.md", "z/x.md", "c/y.md"]))).toEqual(["c/", "  y.md", "z/", "  x.md", "a.md", "b.md"]);
    });

    it("공간 맨 위의 memory 폴더는 「메모리」로 맨 앞에 서고, 그 아래나 다른 이름의 폴더는 그대로다", () =>
    {
        const nodes = buildTree(["a/x.md", "memory/MEMORY.md", "notes/memory/y.md", "brief.md"]);

        expect(nodes.map(nodeLabel)).toEqual(["메모리", "a", "notes", "brief.md"]);
        expect(nodes.map(isMemoryFolder)).toEqual([true, false, false, false]);
        const nested = nodes[2]?.children[0];

        expect(nested?.path).toBe("notes/memory");
        expect(nested !== undefined && isMemoryFolder(nested)).toBe(false);
    });

    it("폴더와 파일의 경로는 뿌리부터 이어 적는다", () =>
    {
        const [dir] = buildTree(["a/b/c.md"]);

        expect(dir?.path).toBe("a");
        expect(dir?.children[0]?.path).toBe("a/b");
        expect(dir?.children[0]?.children[0]?.path).toBe("a/b/c.md");
    });

    it("같은 이름의 파일과 폴더가 함께 서고, 줄의 열쇠는 둘을 구분한다", () =>
    {
        const nodes = buildTree(["notes", "notes/a.md"]);

        expect(lines(nodes)).toEqual(["notes/", "  a.md", "notes"]);
        expect(new Set(nodes.map(nodeKey)).size).toBe(2);
    });

    it("빈 목록은 빈 나무다", () =>
    {
        expect(buildTree([])).toEqual([]);
    });
});

describe("공간이 아닌 폴더", () =>
{
    it("memory: false 로 세우면 맨 위의 memory 폴더도 이름 차례로 서고, 모든 폴더의 경로를 뿌리부터 준다", () =>
    {
        const nodes = buildTree(["SKILL.md", "memory/a.md", "assets/x.png", "scripts/deep/run.sh"], { memory: false });

        expect(lines(nodes)).toEqual(["assets/", "  x.png", "memory/", "  a.md", "scripts/", "  deep/", "    run.sh", "SKILL.md"]);
        expect(folderPaths(nodes)).toEqual(["assets", "memory", "scripts", "scripts/deep"]);
    });
});

describe("연 파일의 폴더", () =>
{
    it("파일을 담은 폴더를 뿌리부터 차례로 준다", () =>
    {
        expect(ancestors("a/b/c.md")).toEqual(["a", "a/b"]);
    });

    it("뿌리에 있는 파일은 펼칠 폴더가 없다", () =>
    {
        expect(ancestors("brief.md")).toEqual([]);
    });
});
