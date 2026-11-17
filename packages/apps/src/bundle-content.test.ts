import { describe, expect, it } from "vitest";

import { CONTENT_BYTES_LIMIT, publicContentFiles } from "./bundle-content";

const files = (entries: Record<string, string>): ReadonlyMap<string, string> => new Map(Object.entries(entries));

describe("패키지의 공개 텍스트 파일", () =>
{
    it("README · LICENSE · skills 아래의 텍스트만 담고 commands · plugin.json · mcp.json 은 담지 않는다", () =>
    {
        const picked = publicContentFiles(files({
            "plugin.json": "{\"extensions\":{\"review\":{\"account\":\"비밀\"}}}",
            "mcp.json": "{\"mcpServers\":{\"x\":{\"headers\":{\"Authorization\":\"Bearer 비밀\"}}}}",
            ".mcp.json": "{}",
            "README.md": "# 안내",
            "LICENSE": "MIT",
            "commands/review.md": "리뷰",
            "skills/ui-review/SKILL.md": "스킬",
            "skills/ui-review/ref/notes.txt": "참고",
            "docs/internal.md": "내부 텍스트",
        }));

        expect(Object.keys(picked)).toEqual(["LICENSE", "README.md", "skills/ui-review/SKILL.md", "skills/ui-review/ref/notes.txt"]);
        expect(JSON.stringify(picked)).not.toContain("비밀");
    });

    it("README · LICENSE 라는 이름이어도 텍스트 확장자(md · txt)가 아니면 담지 않는다", () =>
    {
        expect(Object.keys(publicContentFiles(files({ "README.json": "{}", "README.env": "x", "LICENSE.env": "x", "README.txt": "안내", "LICENSE": "MIT" })))).toEqual(["LICENSE", "README.txt"]);
    });

    it("숨김 경로는 담지 않는다", () =>
    {
        expect(Object.keys(publicContentFiles(files({ "skills/a/.hidden.md": "x", "skills/.git/config.md": "x", "skills/a/SKILL.md": "y" })))).toEqual(["skills/a/SKILL.md"]);
    });

    it("합친 크기가 한도를 넘으면 경로 차례로 넘는 파일부터 뺀다", () =>
    {
        const big = "a".repeat(400 * 1024);
        const picked = publicContentFiles(files({ "README.md": big, "skills/a/SKILL.md": big, "skills/b/SKILL.md": big, "skills/c/SKILL.md": "작은 텍스트" }));

        expect(Object.keys(picked)).toEqual(["README.md", "skills/a/SKILL.md", "skills/c/SKILL.md"]);
        expect(Object.values(picked).reduce((sum, body) => sum + new TextEncoder().encode(body).length, 0)).toBeLessThanOrEqual(CONTENT_BYTES_LIMIT);
    });
});
