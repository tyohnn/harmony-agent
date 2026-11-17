import { describe, expect, it } from "vitest";

import type { StoreAppView, StoreConnectorRow } from "@/lib/store";

import { popularEntries, storeEntries } from "./storeEntries";

const app = (slug: string, installs: number, skills: number, installed = false): StoreAppView => ({
    listing: { id: slug, slug, versionId: "v1", publishedAt: "2026-11-01T00:00:00Z" },
    read: { appId: slug, version: "1.0.0", displayName: slug, prompts: [], server: { name: slug, url: `https://${slug}.test/mcp` }, permissions: [], skills: Array.from({ length: skills }, (_, index) => ({ name: `s${index}`, description: "" })) },
    publisherName: "아크미",
    installs,
    ...(installed ? { installed: { versionId: "v1", outdated: false, addedPermissions: [] } } : {}),
});

const connector = (slug: string, installed = false, mine = false): StoreConnectorRow => ({
    connector: { id: slug, slug, name: slug, url: `https://${slug}.test/mcp`, owner: { kind: mine ? "publisher" : "platform" }, auth: { type: "oauth" }, status: "verified" },
    installed,
    connections: [],
    mine,
    methods: ["oauth"],
});

const entries = storeEntries({
    apps: [app("cards", 3, 2), app("notes", 9, 0), app("done", 99, 1, true)],
    connectors: [connector("notion"), connector("linear", true), connector("mine", false, true)],
    logoOf: () => undefined,
    hrefOf: { app: (slug) => `/apps/${slug}`, connector: (slug) => `/apps/connectors/${slug}` },
});

describe("많이 쓰는 앱", () =>
{
    it("설치한 것은 빼고 스토어 앱이 설치 수의 차례로, 그다음 커넥터가 서며 회색 글은 「무엇이 들었나 · 출처」다", () =>
    {
        expect(entries.map((entry) => `${entry.key} ${entry.line}`)).toEqual([
            "app:notes 커넥터 · 아크미",
            "app:cards 커넥터와 스킬 · 아크미",
            "connector:notion 커넥터 · 기본 제공",
            "connector:mine 커넥터 · 내 커넥터",
        ]);
    });

    it("칩 · 검색으로 거르고 앞의 몇 개만 남긴다", () =>
    {
        expect(popularEntries(entries, "skills", "").map((entry) => entry.key)).toEqual(["app:cards"]);
        expect(popularEntries(entries, undefined, "NOT").map((entry) => entry.key)).toEqual(["app:notes", "connector:notion"]);
        expect(popularEntries(entries, undefined, "", 2)).toHaveLength(2);
    });
});
