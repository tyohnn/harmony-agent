import { describe, expect, it } from "vitest";

import { editsDefinition, instanceSource } from "./agent-listing";
import { canHireMarketListing, hasUnmarketedVersion, marketAppsVerdict, marketCategoriesOf, marketPublishVerdict, marketStanding, newerMarketVersion, pendingMarketVersion, rejectReasonOf, standsInMarket, type MarketListing, type SourceKind } from "./agent-market";
import { blankConfig } from "./definition";
import { harmonyConfig } from "./harmony";
import { OPERATOR_AGENTS } from "./operator-agents";
import type { Principal } from "./identity";

const person = (userId: string): Principal => ({ kind: "person", userId, role: "member", name: userId });

const agent = (extra: { readonly version?: number; readonly archived?: boolean } = {}) => ({ config: blankConfig("조사"), version: extra.version ?? 1, archived: extra.archived ?? false, createdBy: "u-maker" });

const listing = (extra: Partial<MarketListing> = {}): MarketListing => ({
    id: "m1",
    publisher: { kind: "person", tenantId: "t1", userId: "u-maker", agentId: "a1" },
    categories: ["research"],
    latestVersion: 1,
    latestReview: "in_review",
    name: "조사",
    withdrawn: false,
    publishedAt: "2026-11-23T00:00:00.000Z",
    updatedAt: "2026-11-23T00:00:00.000Z",
    ...extra,
});

/**
 * 에이전트 마켓플레이스(2026-11-23, 사람의 결정). 주인이 내 정의의 한 버전을 올리고, 심사를 통과한 버전만 모든 조직에 서며, 앱 칸은 스토어 앱만 가리킨다.
 */
describe("에이전트 마켓플레이스", () =>
{
    it("마켓플레이스 게시본은 심사를 통과해야 모든 조직에 선다", () =>
    {
        const submitted = listing();
        const approved = listing({ version: 1, latestReview: "approved" });

        expect(standsInMarket(submitted)).toBe(false);
        expect(canHireMarketListing(person("u-other"), submitted)).toBe(false);
        expect(marketStanding(submitted)).toBe("in_review");
        expect(marketStanding(listing({ latestReview: "rejected" }))).toBe("rejected");
        expect(standsInMarket(approved)).toBe(true);
        expect(canHireMarketListing(person("u-other"), approved)).toBe(true);
        expect(canHireMarketListing({ kind: "system", via: "schedule" }, approved)).toBe(false);
        expect(marketStanding(approved)).toBe("published");
        // 거두면 새로 고용하지 못한다
        expect(canHireMarketListing(person("u-other"), { ...approved, withdrawn: true })).toBe(false);
        expect(marketStanding({ ...approved, withdrawn: true })).toBe("withdrawn");
    });

    it("새 버전이 심사 중이어도 앞서 통과한 버전이 그대로 선다", () =>
    {
        const reviewing = listing({ version: 1, latestVersion: 2, latestReview: "in_review" });

        expect(standsInMarket(reviewing)).toBe(true);
        expect(marketStanding(reviewing)).toBe("published");
        expect(pendingMarketVersion(reviewing)).toBe(2);
        expect(pendingMarketVersion(listing({ version: 2, latestVersion: 2, latestReview: "approved" }))).toBeUndefined();
    });

    it("심사 중인 새 버전은 고용한 쪽에 새 버전으로 내밀지 않는다", () =>
    {
        const hired = { marketListingId: "m1", agentVersion: 1 };

        expect(newerMarketVersion(hired, listing({ version: 1, latestVersion: 2, latestReview: "in_review" }))).toBeUndefined();
        expect(newerMarketVersion(hired, listing({ version: 1, latestVersion: 2, latestReview: "rejected" }))).toBeUndefined();
        expect(newerMarketVersion(hired, listing({ version: 2, latestVersion: 2, latestReview: "approved" }))).toBe(2);
        // 거둔 게시본은 새 버전을 내밀지 않고, 다른 게시본의 것도 아니다
        expect(newerMarketVersion(hired, listing({ version: 2, latestVersion: 2, latestReview: "approved", withdrawn: true }))).toBeUndefined();
        expect(newerMarketVersion({ marketListingId: "m9", agentVersion: 1 }, listing({ version: 2, latestReview: "approved" }))).toBeUndefined();
    });

    it("스토어 앱이 아닌 앱을 쓰는 에이전트는 마켓플레이스에 게시하지 못한다", () =>
    {
        const installed = new Map<string, SourceKind>([
            ["linear", { kind: "listing" }],
            ["sentry", { kind: "connector" }],
            ["wiki", { kind: "org" }],
            ["zip", { kind: "upload" }],
            ["mine", { kind: "custom" }],
            ["trial", { kind: "version" }],
            ["pasted", undefined],
        ]);

        expect(marketAppsVerdict({ apps: ["linear", "sentry"] }, installed)).toEqual({ ok: true });
        expect(marketAppsVerdict({ apps: [] }, installed)).toEqual({ ok: true });
        expect(marketAppsVerdict({ apps: ["linear", "wiki", "zip", "mine", "trial", "pasted", "gone"] }, installed)).toEqual({
            ok: false,
            reason: "not-store",
            apps: [{ id: "wiki", kind: "org" }, { id: "zip", kind: "upload" }, { id: "mine", kind: "custom" }, { id: "trial", kind: "unlisted" }, { id: "pasted", kind: "custom" }, { id: "gone", kind: "missing" }],
        });
    });

    it("앱 칸이 없는 정의(추가한 앱을 모두 싣는 정의)는 마켓플레이스에 게시하지 못한다", () =>
    {
        expect(marketAppsVerdict({}, new Map())).toEqual({ ok: false, reason: "apps-unset" });
    });

    it("마켓에 올리는 것은 내 정의의 주인만이고, 지금 버전을 이미 올렸으면 다시 올리지 않으며, 거둔 게시본이나 더 새 원본은 다시 올린다", () =>
    {
        expect(marketPublishVerdict(person("u-maker"), agent(), undefined)).toBe("publish");
        expect(marketPublishVerdict(person("u-other"), agent(), undefined)).toBe("missing");
        expect(marketPublishVerdict(person("u-maker"), { ...agent(), config: harmonyConfig() }, undefined)).toBe("missing");
        expect(marketPublishVerdict(person("u-maker"), agent({ archived: true }), undefined)).toBe("archived");
        expect(marketPublishVerdict(person("u-maker"), agent(), { withdrawn: false, latestVersion: 1 })).toBe("current");
        expect(marketPublishVerdict(person("u-maker"), agent({ version: 2 }), { withdrawn: false, latestVersion: 1 })).toBe("republish");
        expect(marketPublishVerdict(person("u-maker"), agent(), { withdrawn: true, latestVersion: 1 })).toBe("republish");
        // 「새 버전」은 내리지 않은 게시본보다 원본이 새것일 때만이다
        expect(hasUnmarketedVersion({ version: 2 }, { withdrawn: false, latestVersion: 1 })).toBe(true);
        expect(hasUnmarketedVersion({ version: 2 }, { withdrawn: true, latestVersion: 1 })).toBe(false);
    });

    it("마켓 게시본으로 고용한 에이전트는 그 게시본의 버전을 가리키고 정의를 고치지 못한다", () =>
    {
        expect(instanceSource({ marketListingId: "m1", agentVersion: 2 })).toEqual({ kind: "market", listingId: "m1", version: 2 });
        expect(instanceSource({ marketListingId: "m1" })).toBeUndefined();
        expect(editsDefinition({ marketListingId: "m1" })).toBe(false);
    });

    it("거절에는 빈칸이 아닌 이유가 있어야 하고, 갈래는 아는 이름만 정한 차례로 남는다", () =>
    {
        expect(rejectReasonOf("  ")).toBeUndefined();
        expect(rejectReasonOf(" 설명이 부족해요 ")).toBe("설명이 부족해요");
        expect(marketCategoriesOf(["research", "nope", "engineering", "research"])).toEqual(["engineering", "research"]);
    });
});

describe("운영이 올리는 마켓 게시본", () =>
{
    it("운영의 정의는 열쇠가 겹치지 않고 앱 칸과 아는 갈래를 늘 적는다", () =>
    {
        expect(new Set(OPERATOR_AGENTS.map((entry) => entry.key)).size).toBe(OPERATOR_AGENTS.length);

        for (const entry of OPERATOR_AGENTS)
        {
            expect(entry.config.apps).toBeDefined();
            expect(entry.categories.length).toBeGreaterThan(0);
            expect(marketCategoriesOf(entry.categories)).toEqual(entry.categories);
        }
    });
});
