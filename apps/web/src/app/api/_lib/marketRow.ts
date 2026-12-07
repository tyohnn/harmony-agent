import type { MarketListing } from "@os-playground/agents";

/**
 * 주인이 보는 내 마켓 게시본 한 줄(2026-11-23). 화면이 읽는 칸(`lib/agentMarket.ts` 의 `OwnMarket`)만 골라 싣는다.
 *
 * ⚠ 올린 사람 · 원본 정의 · 조직의 번호는 싣지 않는다. 주인에게도 화면이 읽지 않는 칸은 밖으로 내지 않는다.
 */
export const ownMarketRow = (listing: MarketListing) => ({
    id: listing.id,
    latestVersion: listing.latestVersion,
    latestReview: listing.latestReview,
    withdrawn: listing.withdrawn,
    categories: listing.categories,
    ...(listing.version === undefined ? {} : { version: listing.version }),
    ...(listing.rejectReason === undefined ? {} : { rejectReason: listing.rejectReason }),
});
