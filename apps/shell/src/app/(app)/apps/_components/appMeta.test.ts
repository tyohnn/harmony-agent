import { describe, expect, it } from "vitest";

import { detailSubtitle, hostOf, rowSubtitle, tabLabel } from "./appMeta";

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
});
