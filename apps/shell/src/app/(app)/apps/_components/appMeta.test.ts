import { describe, expect, it } from "vitest";

import { authMeta, connectorDetail, dateLabel, hostOf, isNewListing, rowSubtitle } from "./appMeta";

describe("앱의 회색 한 줄", () =>
{
    it("목록 줄은 만든 곳과 설명을 점으로 잇고, 둘 다 비면 서버 주소를 보인다", () =>
    {
        expect(rowSubtitle({ publisher: "아크미", description: "할 일을 카드로 모아요.", fallback: "https://a.test/mcp" })).toBe("아크미 · 할 일을 카드로 모아요.");
        expect(rowSubtitle({ description: "할 일을 카드로 모아요.", fallback: "https://a.test/mcp" })).toBe("할 일을 카드로 모아요.");
        expect(rowSubtitle({ publisher: " ", fallback: "https://a.test/mcp" })).toBe("https://a.test/mcp");
    });

    it("서버 주소에서 호스트만 뽑고, 주소가 아니면 그대로 낸다", () =>
    {
        expect(hostOf("https://example.com/mcp")).toBe("example.com");
        expect(hostOf("주소 아님")).toBe("주소 아님");
    });

    it("게시한 지 이레가 안 됐으면 새 것이고, 시각을 모르면 새 것이 아니다", () =>
    {
        const now = Date.parse("2026-11-10T00:00:00Z");

        expect(isNewListing("2026-11-05T00:00:00Z", now)).toBe(true);
        expect(isNewListing("2026-11-01T00:00:00Z", now)).toBe(false);
        expect(isNewListing("2026-11-09T00:00:00Z", 0)).toBe(false);
    });

    it("커넥터 줄을 펼치면 연결이 끝났을 때는 다시 연결하라고, 아니면 접근하는 호스트를 적는다", () =>
    {
        expect(connectorDetail({ state: "needs-reconnect", protected: true }, "mcp.stripe.com")).toBe("연결이 만료됐어요. 다시 연결하면 다시 인증해요.");
        expect(connectorDetail({ state: "not-connected", protected: true }, "mcp.stripe.com")).toBe("연결하면 mcp.stripe.com에 접근해요.");
        expect(connectorDetail(undefined, "mcp.stripe.com")).toBe("mcp.stripe.com에 접근해요.");
    });

    it("인증 칸은 지켜지지 않으면 「필요 없음」, 아니면 연결 방식이고, 연결 상태를 모르면 서지 않는다", () =>
    {
        expect(authMeta({ protected: false })).toBe("필요 없음");
        expect(authMeta({ protected: true })).toBe("OAuth");
        expect(authMeta({ protected: true, methods: ["oauth", "api_key"] })).toBe("OAuth · API 키");
        expect(authMeta({ protected: true, method: "api_key" })).toBe("API 키");
        expect(authMeta(undefined)).toBeUndefined();
    });

    it("날짜는 글의 날짜 그대로 「2026년 11월 6일」로 적고, 날짜가 아니면 적지 않는다", () =>
    {
        expect(dateLabel("2026-11-06T23:59:00.000Z")).toBe("2026년 11월 6일");
        expect(dateLabel("어제")).toBeUndefined();
    });
});
