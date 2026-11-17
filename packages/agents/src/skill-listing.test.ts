import { describe, expect, it } from "vitest";

import { canManageListing, LISTING_BYTES_LIMIT, listingFilesProblem } from "./skill-listing";

const file = (path: string, mediaType = "text/markdown", size = 10) => ({ path, mediaType, size });

describe("독립 스킬의 스토어 게시 규칙", () =>
{
    it("올리고 거두고 추가하는 일은 조직 소유자만 한다", () =>
    {
        expect(canManageListing("owner")).toBe(true);
        expect(canManageListing("member")).toBe(false);
        expect(canManageListing(undefined)).toBe(false);
    });

    it("텍스트 파일만 업로드할 수 있고, 텍스트가 아닌 파일은 그 경로와 함께 거절한다", () =>
    {
        expect(listingFilesProblem([file("SKILL.md"), file("scripts/run.sh", "text/x-shellscript")])).toBeUndefined();
        expect(listingFilesProblem([file("SKILL.md"), file("assets/logo.png", "image/png")])).toBe("텍스트 파일만 업로드할 수 있어요. 올리지 못하는 파일: assets/logo.png");
    });

    it("합친 크기가 한도를 넘으면 거절하고 한도 그대로는 올릴 수 있다", () =>
    {
        expect(listingFilesProblem([file("a.md", "text/markdown", LISTING_BYTES_LIMIT)])).toBeUndefined();
        expect(listingFilesProblem([file("a.md", "text/markdown", LISTING_BYTES_LIMIT), file("b.md", "text/markdown", 1)])).toBe("합쳐서 512KB까지 올릴 수 있어요.");
    });
});
