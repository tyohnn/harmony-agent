import { describe, expect, it } from "vitest";

import { activeListing } from "./skillsApi";
import type { SkillListingRow } from "./store";

const listing = (id: string, sourceSkillId: string, status: SkillListingRow["status"]): SkillListingRow => ({
    id,
    sourceSkillId,
    name: "korean-commit",
    description: "한국어 커밋 메시지를 쓸 때",
    version: 1,
    categories: [],
    status,
    submittedAt: "2026-11-12T00:00:00.000Z",
    fileCount: 1,
});

describe("스킬 상세의 게시 상태", () =>
{
    it("이 스킬로 업로드한 줄 가운데 심사 중이거나 게시된 줄을 선택한다", () =>
    {
        const rows = [listing("l1", "s2", "published"), listing("l2", "s1", "submitted")];

        expect(activeListing(rows, "s1")?.id).toBe("l2");
        expect(activeListing([listing("l3", "s1", "published")], "s1")?.id).toBe("l3");
    });

    it("거절하거나 거둔 줄과 다른 스킬의 줄은 배지를 세우지 않는다", () =>
    {
        const rows = [listing("l1", "s1", "rejected"), listing("l2", "s1", "withdrawn"), listing("l3", "s2", "published")];

        expect(activeListing(rows, "s1")).toBeUndefined();
    });
});
