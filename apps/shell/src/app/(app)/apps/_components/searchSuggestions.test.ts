import { describe, expect, it } from "vitest";

import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";
import type { StandaloneSkillView, StoreAppView, StoreConnectorRow } from "@/lib/store";

import { fallbackLook, pickSuggestions, searchCandidates, type Suggestion } from "./searchSuggestions";

const suggestion = (name: string, description?: string, content: Suggestion["content"] = "connector"): Suggestion => ({
    key: name,
    name,
    description,
    href: `/apps/${name}`,
    logo: undefined,
    content,
    line: "커넥터",
});

const storeApp = (slug: string, name: string, skills: number, installed = false): StoreAppView => ({
    listing: { id: slug, slug, versionId: "v1", publishedAt: "2026-11-01T00:00:00Z" },
    read: { appId: slug, version: "1.0.0", displayName: name, prompts: [], server: { name: slug, url: `https://${slug}.test/mcp` }, permissions: [], skills: Array.from({ length: skills }, (_, index) => ({ name: `s${index}`, description: "" })) },
    publisherName: "아크미",
    auth: "none",
    installs: 0,
    ...(installed ? { installed: { versionId: "v1", outdated: false, addedPermissions: [] } } : {}),
});

const connector = (slug: string, name: string, installed = false): StoreConnectorRow => ({
    connector: { id: slug, slug, name, url: `https://${slug}.test/mcp`, owner: { kind: "platform" }, auth: { type: "oauth" }, status: "verified" },
    installed,
    connections: [],
    mine: false,
    methods: ["oauth"],
});

const standalone = (id: string, name: string): StandaloneSkillView => ({ id, name, description: `${name} 스킬`, categories: [], publisherName: "캠프라인", version: 1, publishedAt: "2026-11-01T00:00:00Z", adds: 0, added: false, fileCount: 1 });

const installedApp = (id: string, name: string, kind: InstalledApp["kind"]): { readonly app: InstalledApp; readonly connection: undefined } => ({
    app: { id, name, server: { url: `https://${id}.example.com/mcp` }, permissions: [], granted: [], ...(kind === undefined ? {} : { kind }) },
    connection: undefined,
});

const org = (id: string, name: string, skills: number): OrgAppView => ({ id, name, createdBy: "u-1", createdAt: "2026-11-16T00:00:00.000Z", archived: false, connected: false, canArchive: true, canAttach: true, canAddSkills: true, added: true, skills });

describe("검색칸의 드롭다운에 서는 앱", () =>
{
    it("빈 검색어면 아무것도 서지 않는다", () =>
    {
        expect(pickSuggestions([suggestion("노션")], "  ", undefined)).toEqual([]);
    });

    it("이름이나 설명에 검색어가 들었으면 대소문자를 가리지 않고 선다", () =>
    {
        const picked = pickSuggestions([suggestion("Notion"), suggestion("리니어", "이슈를 NOTE 해요"), suggestion("피그마")], "no", undefined);

        expect(picked.map((row) => row.name)).toEqual(["Notion", "리니어"]);
    });

    it("이름이 검색어로 시작하는 앱이 먼저, 이름의 가운데에 든 앱이 다음, 설명에만 든 앱이 마지막에 선다", () =>
    {
        const picked = pickSuggestions([suggestion("메모", "노트를 적어요"), suggestion("팀 노트"), suggestion("노트북")], "노트", undefined);

        expect(picked.map((row) => row.name)).toEqual(["노트북", "팀 노트", "메모"]);
    });

    it("맞는 앱이 많아도 위에서 다섯 개까지만 선다", () =>
    {
        const rows = ["a1", "a2", "a3", "a4", "a5", "a6", "a7"].map((name) => suggestion(name));

        expect(pickSuggestions(rows, "a", undefined).map((row) => row.name)).toEqual(["a1", "a2", "a3", "a4", "a5"]);
    });

    it("로고가 없으면 스킬만 든 앱은 스킬 아이콘, 커넥터가 든 앱은 이름의 첫 글자 타일로 선다", () =>
    {
        expect((["skills", "connector", "both", "none"] as const).map(fallbackLook)).toEqual(["skill", "tile", "tile", "tile"]);
    });

    it("갈래 칩을 골랐으면 그 갈래의 앱만 선다", () =>
    {
        const rows = [suggestion("노트 커넥터", undefined, "connector"), suggestion("노트 스킬", undefined, "skills"), suggestion("노트 둘 다", undefined, "both")];

        expect(pickSuggestions(rows, "노트", "skills").map((row) => row.name)).toEqual(["노트 스킬", "노트 둘 다"]);
    });
});

describe("드롭다운의 후보", () =>
{
    const candidates = searchCandidates({
        installed: [installedApp("notion-1", "노션", "connector")],
        orgApps: [org("o-1", "주간 보고", 2)],
        storeApps: [storeApp("cards", "카드", 1), storeApp("done", "완료한 앱", 0, true)],
        storeConnectors: [connector("notion", "노션", true), connector("linear", "리니어")],
        standalone: [standalone("l1", "회의록")],
    }, "u-2");

    it("설치한 앱 · 스토어 앱 · 카탈로그 커넥터 · 독립 스킬이 모두 후보이고 회색 글은 「무엇이 들었나 · 출처」다", () =>
    {
        expect(candidates.map((row) => `${row.name} ${row.line}`)).toEqual([
            "노션 커넥터 · 기본 제공",
            "주간 보고 스킬 · 우리 조직",
            "카드 커넥터와 스킬 · 아크미",
            "완료한 앱 커넥터 · 아크미",
            "리니어 커넥터 · 기본 제공",
            "회의록 스킬 · 캠프라인",
        ]);
    });

    it("줄은 그 앱의 상세로 가고 독립 스킬은 게시 줄 번호의 상세로 간다", () =>
    {
        expect(candidates.find((row) => row.name === "회의록")?.href).toBe("/apps/l1");
        expect(candidates.find((row) => row.name === "주간 보고")?.href).toBe("/apps/o-1");
    });

    it("설치한 커넥터의 카탈로그 줄은 빠지고, 같은 상세로 가는 줄은 설치한 앱의 줄 하나만 남는다", () =>
    {
        const merged = searchCandidates({
            installed: [installedApp("cards", "카드", "listing")],
            orgApps: [],
            storeApps: [storeApp("cards", "카드", 1, true)],
            storeConnectors: [],
            standalone: [],
        }, undefined);

        expect(merged.map((row) => row.key)).toEqual(["mine:cards"]);
    });

    it("읽지 못한 목록은 빈 목록으로 본다", () =>
    {
        expect(searchCandidates({ installed: undefined, orgApps: undefined, storeApps: undefined, storeConnectors: undefined, standalone: undefined }, undefined)).toEqual([]);
    });
});
