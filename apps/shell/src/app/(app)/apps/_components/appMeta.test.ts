import { describe, expect, it } from "vitest";

import { authMeta, dateLabel, hostOf, rowSubtitle } from "./appMeta";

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

    it("인증 칸은 지켜지지 않으면 「필요 없음」, 아니면 연결 방식이고, 연결 상태를 모르면 서지 않는다", () =>
    {
        expect(authMeta({ protected: false })).toBe("필요 없음");
        expect(authMeta({ protected: true })).toBe("로그인 필요");
        expect(authMeta({ protected: true, methods: ["oauth", "api_key"] })).toBe("로그인 또는 API 키 필요");
        expect(authMeta({ protected: true, method: "api_key" })).toBe("API 키 필요");
        expect(authMeta(undefined)).toBeUndefined();
    });

    it("날짜는 글의 날짜 그대로 「2026년 11월 6일」로 적고, 날짜가 아니면 적지 않는다", () =>
    {
        expect(dateLabel("2026-11-06T23:59:00.000Z")).toBe("2026년 11월 6일");
        expect(dateLabel("어제")).toBeUndefined();
    });
});
