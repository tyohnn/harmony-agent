import { describe, expect, it } from "vitest";

import { creationProblem, filesUnder, foldersWithout, joinPath, treeRows } from "./skillTree";

describe("스킬 파일 나무", () =>
{
    it("SKILL.md 가 맨 앞이고 폴더가 먼저, 그다음 파일이며 폴더 안은 한 겹 들여 이름 차례로 이어진다", () =>
    {
        const rows = treeRows(["notes.md", "scripts/run.sh", "scripts/lib/util.sh", "a.md"], []);

        expect(rows.map((row) => `${row.depth}${row.kind === "folder" ? "/" : ":"}${row.path}`)).toEqual([
            "0:SKILL.md", "0/scripts", "1/scripts/lib", "2:scripts/lib/util.sh", "1:scripts/run.sh", "0:a.md", "0:notes.md",
        ]);
    });

    it("파일이 없는 폴더도 나무에 서고, 파일의 윗 폴더는 따로 적지 않아도 선다", () =>
    {
        expect(treeRows([], ["empty"]).map((row) => row.path)).toEqual(["SKILL.md", "empty"]);
        expect(treeRows(["x/y/z.md"], []).filter((row) => row.kind === "folder").map((row) => row.path)).toEqual(["x", "x/y"]);
    });

    it("새 파일 · 폴더의 경로는 선택한 폴더 밑에 이름을 붙이고 앞뒤 공백을 제거한다", () =>
    {
        expect(joinPath("", " a.md ")).toBe("a.md");
        expect(joinPath("scripts", "run.sh")).toBe("scripts/run.sh");
    });

    it("같은 이름 · 숨김 · 상위 폴더 · 빈 이름은 거절하고 SKILL.md 는 새로 만들지 못한다", () =>
    {
        expect(creationProblem("file", "", "SKILL.md", [], [])).toBeDefined();
        expect(creationProblem("file", "scripts", "run.sh", ["scripts/run.sh"], ["scripts"])).toBe("같은 이름의 파일이 있어요.");
        expect(creationProblem("file", "", ".env", [], [])).toBeDefined();
        expect(creationProblem("file", "", "", [], [])).toBeDefined();
        expect(creationProblem("folder", "", "scripts", [], ["scripts"])).toBe("같은 이름이 있어요.");
        expect(creationProblem("folder", "", "..", [], [])).toBeDefined();
        expect(creationProblem("folder", "", "", [], [])).toBe("폴더 이름을 적어 주세요.");
        expect(creationProblem("folder", "scripts", "lib", ["scripts/run.sh"], ["scripts"])).toBeUndefined();
        expect(creationProblem("file", "scripts", "run.sh", [], ["scripts"])).toBeUndefined();
    });

    it("폴더를 삭제하면 그 아래 파일과 폴더도 함께 빠진다", () =>
    {
        expect(filesUnder("scripts", ["scripts/run.sh", "scripts/lib/u.sh", "scriptsx/a.md", "b.md"])).toEqual(["scripts/run.sh", "scripts/lib/u.sh"]);
        expect(foldersWithout("scripts", ["scripts", "scripts/lib", "other"])).toEqual(["other"]);
    });
});
