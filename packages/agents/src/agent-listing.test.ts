import { describe, expect, it } from "vitest";

import { canHireListing, editsDefinition, hasUnsharedVersion, instanceSource, newerListingVersion, publishVerdict } from "./agent-listing";
import { blankConfig } from "./definition";
import { harmonyConfig } from "./harmony";
import type { Principal } from "./identity";

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: userId });

const agent = (extra: { readonly version?: number; readonly archived?: boolean; readonly createdBy?: string } = {}) => ({
    config: blankConfig("조사"),
    version: extra.version ?? 1,
    archived: extra.archived ?? false,
    createdBy: extra.createdBy ?? "u-maker",
});

/**
 * 에이전트의 게시본(2026-11-23, 사람의 결정). 주인이 내 정의의 한 버전을 게시하고, 같은 조직의 다른 사람이 그 버전을 그대로 고용한다.
 */
describe("에이전트의 게시본", () =>
{
    it("게시는 정의의 주인만 하고, 지금 버전이 이미 게시 중이면 다시 게시하지 않는다", () =>
    {
        expect(publishVerdict(person("u-maker"), agent(), undefined)).toBe("publish");
        expect(publishVerdict(person("u-other", "owner"), agent(), undefined)).toBe("missing");
        expect(publishVerdict(person("u-maker"), undefined, undefined)).toBe("missing");
        expect(publishVerdict(person("u-maker"), agent({ archived: true }), undefined)).toBe("archived");
        expect(publishVerdict(person("u-maker"), agent({ version: 2 }), { status: "published", version: 2 })).toBe("current");
        expect(publishVerdict(person("u-maker"), agent({ version: 3 }), { status: "published", version: 2 })).toBe("republish");
        expect(publishVerdict(person("u-maker"), agent({ version: 2 }), { status: "withdrawn", version: 2 })).toBe("republish");
        // 시스템은 게시하지 않는다. 하모니는 주인이 없어 아무도 게시하지 못한다
        expect(publishVerdict({ kind: "system", via: "schedule" }, agent(), undefined)).toBe("missing");
        expect(publishVerdict(person("u-maker"), { config: harmonyConfig(), version: 1, archived: false, createdBy: "u-maker" }, undefined)).toBe("missing");
    });

    it("원본이 게시 중인 버전보다 새것일 때만 「새 버전 공유」가 선다", () =>
    {
        expect(hasUnsharedVersion({ version: 3 }, { status: "published", version: 2 })).toBe(true);
        expect(hasUnsharedVersion({ version: 2 }, { status: "published", version: 2 })).toBe(false);
        expect(hasUnsharedVersion({ version: 3 }, { status: "withdrawn", version: 2 })).toBe(false);
    });

    it("새로 고용하는 것은 사람만이고 조직 공유로 게시 중인 게시본만이다", () =>
    {
        expect(canHireListing(person("u-other"), { status: "published", scope: "org" })).toBe(true);
        expect(canHireListing(person("u-other"), { status: "withdrawn", scope: "org" })).toBe(false);
        expect(canHireListing(person("u-other"), { status: "published", scope: "market" })).toBe(false);
        expect(canHireListing(person(""), { status: "published", scope: "org" })).toBe(false);
        expect(canHireListing({ kind: "system", via: "hook" }, { status: "published", scope: "org" })).toBe(false);
    });

    it("고용한 에이전트는 내 정의나 게시본의 한 버전 가운데 하나를 가리키고, 게시본으로 고용한 것은 정의를 고치지 않는다", () =>
    {
        expect(instanceSource({ agentId: "a-1" })).toEqual({ kind: "agent", agentId: "a-1" });
        expect(instanceSource({ agentId: "a-1", agentVersion: 2 })).toEqual({ kind: "agent", agentId: "a-1", version: 2 });
        expect(instanceSource({ listingId: "l-1", agentVersion: 3 })).toEqual({ kind: "listing", listingId: "l-1", version: 3 });
        expect(instanceSource({ listingId: "l-1" })).toBeUndefined();
        expect(instanceSource({})).toBeUndefined();
        expect(editsDefinition({ listingId: "l-1" })).toBe(false);
        expect(editsDefinition({})).toBe(true);
    });

    it("게시 중인 게시본의 버전이 더 새것일 때만 그 게시본으로 고용한 에이전트에 새 버전이 선다", () =>
    {
        const listing = { id: "l-1", status: "published" as const, version: 3 };

        expect(newerListingVersion({ listingId: "l-1", agentVersion: 2 }, listing)).toBe(3);
        expect(newerListingVersion({ listingId: "l-1", agentVersion: 3 }, listing)).toBeUndefined();
        expect(newerListingVersion({ listingId: "l-2", agentVersion: 1 }, listing)).toBeUndefined();
        expect(newerListingVersion({ listingId: "l-1", agentVersion: 2 }, { ...listing, status: "withdrawn" })).toBeUndefined();
    });
});
