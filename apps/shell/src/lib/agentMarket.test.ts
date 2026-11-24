import { describe, expect, it } from "vitest";

import { madeBy, marketBadge, marketMenu, marketRefusalText, rejectionNote, type OwnMarket } from "./agentMarket";

const market = (extra: Partial<OwnMarket> = {}): OwnMarket => ({ id: "m1", latestVersion: 1, latestReview: "in_review", withdrawn: false, categories: ["research"], ...extra });

/**
 * 마켓플레이스가 에이전트 상세에 세우는 ⋯ 항목과 배지, 올리지 못한 까닭의 글(2026-11-23). 판정 자체는 도메인의 `agent-market.test.ts` 가 잰다.
 */
describe("에이전트 상세의 마켓플레이스", () =>
{
    it("올린 적 없거나 내린 에이전트는 「마켓플레이스에 게시하기」, 올린 에이전트는 「내리기」이고 원본이 새것이면 새 버전 게시가 앞에 선다", () =>
    {
        expect(marketMenu({ version: 1 }, undefined).map((item) => item.action)).toEqual(["publish"]);
        expect(marketMenu({ version: 1 }, market({ withdrawn: true })).map((item) => item.action)).toEqual(["publish"]);
        expect(marketMenu({ version: 1 }, market()).map((item) => item.action)).toEqual(["withdraw"]);
        expect(marketMenu({ version: 2 }, market()).map((item) => item.action)).toEqual(["republish", "withdraw"]);
        expect(marketMenu({ version: 2, archived: true }, market())).toEqual([]);
    });

    it("심사 상태는 배지 하나로 보이고, 서 있는 버전이 있으면 새 버전의 심사를 함께 적는다", () =>
    {
        expect(marketBadge(undefined)).toBeUndefined();
        expect(marketBadge(market({ withdrawn: true, version: 1 }))).toBeUndefined();
        expect(marketBadge(market())?.label).toBe("마켓 심사 중");
        expect(marketBadge(market({ latestReview: "rejected" }))?.label).toBe("마켓 심사 거절");
        expect(marketBadge(market({ version: 1, latestReview: "approved" }))?.label).toBe("마켓 v1");
        expect(marketBadge(market({ version: 1, latestVersion: 2 }))?.label).toBe("마켓 v1 · 새 버전 심사 중");
        expect(marketBadge(market({ version: 1, latestVersion: 2, latestReview: "rejected" }))?.label).toBe("마켓 v1 · 새 버전 거절");
    });

    it("거절 사유는 설명을 대신하지 않고 따로 한 줄이며, 내렸거나 거절되지 않았으면 서지 않는다", () =>
    {
        expect(rejectionNote(market({ latestReview: "rejected", rejectReason: "설명이 부족해요" }))).toBe("거절 사유: 설명이 부족해요");
        expect(rejectionNote(market({ latestReview: "rejected", rejectReason: "설명이 부족해요", withdrawn: true }))).toBeUndefined();
        expect(rejectionNote(market())).toBeUndefined();
    });

    it("올린 쪽은 앱 스토어처럼 「만든 곳 · {이름}」으로 선다", () =>
    {
        expect(madeBy("기본 제공")).toBe("만든 곳 · 기본 제공");
    });

    it("스토어 앱이 아닌 앱 때문에 올리지 못하면 빼야 할 앱의 이름과 그 출처를 적는다", () =>
    {
        expect(marketRefusalText("not-store", [{ name: "사내 위키", kind: "org" }, { name: "내 서버", kind: "custom" }])).toBe("스토어에 있는 앱만 쓰는 에이전트를 게시할 수 있어요. 이 앱을 빼 주세요: 사내 위키(조직 앱), 내 서버(커스텀 커넥터)");
        expect(marketRefusalText("apps-unset")).toContain("구성 탭의 「앱」");
    });
});
