import { describe, expect, it } from "vitest";

import { nextTab, recentItems, screenItems, SEARCH_TABS, showsActions, type SearchItem } from "./search";

const items: ReadonlyArray<SearchItem> = [
    { kind: "session", id: "s1", title: "README 고치기", pinned: false },
    { kind: "project", id: "p1", title: "할일 앱", pinned: true },
    { kind: "session", id: "s2", title: "remove 명령", pinned: false },
];

describe("검색 창", () =>
{
    it("유형 탭은 실물의 차례에서 아티팩트만 뺀 여섯이다", () =>
    {
        expect(SEARCH_TABS.map((tab) => tab.label)).toEqual(["전체", "채팅", "프로젝트", "세션", "작업", "예약됨"]);
    });

    it("← · → 로 유형을 바꾸고, 끝에서는 반대쪽 끝으로 돈다", () =>
    {
        expect(nextTab("all", 1)).toBe("chat");
        expect(nextTab("all", -1)).toBe("scheduled");
        expect(nextTab("scheduled", 1)).toBe("all");
    });

    it("최근 항목은 고른 유형의 것만 받은 차례대로 보이고, 새로 만들기는 「전체」에서만 보인다", () =>
    {
        expect(recentItems(items, "all").map((item) => item.id)).toEqual(["s1", "p1", "s2"]);
        expect(recentItems(items, "session").map((item) => item.id)).toEqual(["s1", "s2"]);
        expect(recentItems(items, "chat")).toEqual([]);
        expect(showsActions("all")).toBe(true);
        expect(showsActions("project")).toBe(false);
    });

    it("찾는 말이 없으면 최근 항목은 다섯까지만, 찾는 말이 있으면 모두 내놓는다", () =>
    {
        const many: ReadonlyArray<SearchItem> = Array.from({ length: 8 }, (_, index) => ({ kind: "session", id: `s${index}`, title: `세션 ${index}`, pinned: false }));

        expect(recentItems(many, "all")).toHaveLength(5);
        expect(recentItems(many, "all", "세션")).toHaveLength(8);
    });

    it("「화면」 묶음은 에이전트 겹의 여덟 화면을 사이드바 순서로 내고 「전체」에서만 보인다", () =>
    {
        expect(screenItems("all").map((item) => item.label)).toEqual([
            "에이전트 · 개요", "에이전트 · 만들기", "에이전트 · 에이전트", "에이전트 · 세션", "에이전트 · 배포", "에이전트 · 환경", "에이전트 · 메모리", "에이전트 · 자격 증명 금고",
        ]);
        expect(screenItems("all")[6]?.href).toBe("/agents/memory");
        expect(screenItems("session")).toEqual([]);
    });
});
