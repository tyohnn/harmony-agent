import { describe, expect, it } from "vitest";

import { detailSubtitle, hostOf, isNewListing, rowSubtitle, skillDetailSubtitle, tabLabel } from "./appMeta";

describe("앱의 회색 한 줄", () =>
{
    it("목록 줄은 만든 곳과 설명을 점으로 잇고, 둘 다 비면 서버 주소를 보인다", () =>
    {
        expect(rowSubtitle({ publisher: "아크미", description: "할 일을 카드로 모아요.", fallback: "https://a.test/mcp" })).toBe("아크미 · 할 일을 카드로 모아요.");
        expect(rowSubtitle({ description: "할 일을 카드로 모아요.", fallback: "https://a.test/mcp" })).toBe("할 일을 카드로 모아요.");
        expect(rowSubtitle({ publisher: " ", fallback: "https://a.test/mcp" })).toBe("https://a.test/mcp");
    });

    it("상세 머리는 스킬이 없으면 스킬 칸을 빼고 만든 곳 · 버전만 잇는다", () =>
    {
        expect(detailSubtitle({ publisher: "아크미", version: "1.2.0", skills: 3 })).toBe("아크미 · 버전 1.2.0 · 스킬 3");
        expect(detailSubtitle({ publisher: "아크미", version: "1.2.0", skills: 0 })).toBe("아크미 · 버전 1.2.0");
    });

    it("탭 이름은 셀 것이 있을 때만 숫자를 붙인다", () =>
    {
        expect(tabLabel("스킬", 2)).toBe("스킬 2");
        expect(tabLabel("스킬", 0)).toBe("스킬");
    });

    it("서버 주소에서 호스트만 뽑고, 주소가 아니면 그대로 낸다", () =>
    {
        expect(hostOf("https://example.com/mcp")).toBe("example.com");
        expect(hostOf("주소 아님")).toBe("주소 아님");
    });

    it("스킬 상세 머리는 「만든 곳에서 · 버전 · Skills N개 · 업데이트됨」이고 빈 칸은 뺀다", () =>
    {
        expect(skillDetailSubtitle({ publisher: "아크미", version: "1.0.0", skills: 3, updated: "33분 전" })).toBe("아크미에서 · 1.0.0 · Skills 3개 · 33분 전 업데이트됨");
        expect(skillDetailSubtitle({ publisher: "아크미", version: "1.0.0", skills: 0, updated: "" })).toBe("아크미에서 · 1.0.0");
    });

    it("게시한 지 이레가 안 됐으면 새 것이고, 시각을 모르면 새 것이 아니다", () =>
    {
        const now = Date.parse("2026-11-10T00:00:00Z");

        expect(isNewListing("2026-11-05T00:00:00Z", now)).toBe(true);
        expect(isNewListing("2026-11-01T00:00:00Z", now)).toBe(false);
        expect(isNewListing("2026-11-09T00:00:00Z", 0)).toBe(false);
    });
});
