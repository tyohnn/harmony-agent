import { describe, expect, it } from "vitest";

import { marketBadge, marketMenu, marketRefusalText, type OwnMarket } from "./agentMarket";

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
        expect(marketBadge(market({ version: 1, latestReview: "approved" }))?.label).toBe("마켓 게시 중 · v1");
        expect(marketBadge(market({ version: 1, latestVersion: 2 }))?.label).toBe("마켓 게시 중 · v1 · 새 버전 심사 중");
        expect(marketBadge(market({ version: 1, latestVersion: 2, latestReview: "rejected" }))?.label).toBe("마켓 게시 중 · v1 · 새 버전 거절");
    });

    it("스토어 앱이 아닌 앱 때문에 올리지 못하면 빼야 할 앱과 그 출처를 적는다", () =>
    {
        expect(marketRefusalText("not-store", [{ id: "wiki", kind: "org" }, { id: "mine", kind: "custom" }])).toBe("마켓플레이스에는 스토어 앱만 쓰는 에이전트를 게시할 수 있어요. 빼야 할 앱: wiki(조직 앱), mine(커스텀 커넥터)");
        expect(marketRefusalText("apps-unset")).toContain("구성 탭의 「앱」");
    });
});
