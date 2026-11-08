import { describe, expect, it } from "vitest";

import { drivePathOf, folderKeys, sizeText, treeOf, viewPath } from "./memoryStoresApi";

describe("메모리 저장소의 경로", () =>
{
    it("화면의 경로는 / 로 시작하고 드라이브의 memory/ 로 옮겨진다", () =>
    {
        expect(drivePathOf("/notes/a.md")).toBe("memory/notes/a.md");
        expect(viewPath("memory/notes/a.md")).toBe("/notes/a.md");
        expect(viewPath("memory/MEMORY.md")).toBe("/MEMORY.md");
    });

    it("/ 로 시작하지 않거나 .. 조각이 있거나 폴더로 끝나는 경로는 받지 않는다", () =>
    {
        expect(drivePathOf("notes/a.md")).toBeUndefined();
        expect(drivePathOf("/../a.md")).toBeUndefined();
        expect(drivePathOf("/a//b.md")).toBeUndefined();
        expect(drivePathOf("/a/")).toBeUndefined();
        expect(drivePathOf("/")).toBeUndefined();
    });

    it("나무는 폴더가 앞이고 핵심 메모리가 맨 위다", () =>
    {
        const tree = treeOf(["memory/z.md", "memory/notes/a.md", "memory/MEMORY.md"]);

        expect(tree.map((node) => node.name)).toEqual(["MEMORY.md", "notes", "z.md"]);
        expect(tree[1]?.children.map((node) => node.path)).toEqual(["memory/notes/a.md"]);
        expect(folderKeys(tree)).toEqual(["/notes"]);
    });

    it("크기는 B 와 KB 로 적는다", () =>
    {
        expect(sizeText(340)).toBe("340B");
        expect(sizeText(2048)).toBe("2.0KB");
        expect(sizeText(20_480)).toBe("20KB");
    });
});
