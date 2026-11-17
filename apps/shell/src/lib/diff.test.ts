import { describe, expect, it } from "vitest";

import { parsePatch } from "./diff";

const PATCH = [
    "diff --git a/README.md b/README.md",
    "index d97b7e7..fb8f384 100644",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -7,3 +7,3 @@",
    " ```",
    "-npm instal",
    "+npm install",
    " ```",
    "diff --git a/new.txt b/new.txt",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/new.txt",
    "@@ -0,0 +1 @@",
    "+새 파일",
    "",
].join("\n");

describe("패치 읽기", () =>
{
    it("파일마다 나누고, 덩어리 헤더에서 줄 번호를 세어 삭제한 줄과 더한 줄을 구분한다", () =>
    {
        const files = parsePatch(PATCH);

        expect(files.map((file) => file.path)).toEqual(["README.md", "new.txt"]);
        expect(files[0]?.lines).toEqual([
            { kind: "hunk", text: "@@ -7,3 +7,3 @@" },
            { kind: "context", old: 7, new: 7, text: "```" },
            { kind: "del", old: 8, text: "npm instal" },
            { kind: "add", new: 8, text: "npm install" },
            { kind: "context", old: 9, new: 9, text: "```" },
        ]);
        expect(files[1]?.lines.at(-1)).toEqual({ kind: "add", new: 1, text: "새 파일" });
    });
});
