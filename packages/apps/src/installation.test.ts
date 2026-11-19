import { describe, expect, it } from "vitest";

import { addedFrom, legacyAppsOf, SELF_ADDED, type InstallationSource } from "./installation";

/**
 * 조직이 설치한 앱 한 줄과, DB 로 옮기기 전의 파일(`.sessions/apps*.json`)을 읽는 규칙.
 */
const app = (id: string): Record<string, unknown> => ({ id, name: id, server: { url: "http://127.0.0.1:3820/mcp" }, permissions: [] });

describe("지난 파일의 설치한 앱", () =>
{
    it("지난 파일의 앱을 적힌 차례대로 읽고, 읽지 못하는 줄과 같은 번호의 앞선 줄은 버린다", () =>
    {
        const body = { apps: [app("alpha"), { id: "Broken" }, app("beta"), { ...app("alpha"), name: "다시 설치한 알파" }] };

        expect(legacyAppsOf(body).map((manifest) => [manifest.id, manifest.name])).toEqual([["beta", "beta"], ["alpha", "다시 설치한 알파"]]);
    });

    it("모양이 틀린 파일은 빈 목록이다", () =>
    {
        expect(legacyAppsOf(null)).toEqual([]);
        expect(legacyAppsOf({ apps: "x" })).toEqual([]);
        expect(legacyAppsOf([app("alpha")])).toEqual([]);
    });
});

describe("앱이 온 곳", () =>
{
    const read = { appId: "cards", version: "1.0.0", displayName: "카드", prompts: [], server: { name: "cards", url: "https://cards.example.com/mcp" }, permissions: [], webhookEvents: [], skills: [] };
    const sources: Readonly<Record<string, InstallationSource>> = {
        listing: { kind: "listing", listingId: "l-1", versionId: "v-1" },
        connector: { kind: "connector", connectorId: "conn_notion" },
        org: { kind: "org", createdBy: "u-1" },
        version: { kind: "version", bundleId: "b-1", versionId: "v-1" },
        upload: { kind: "upload", hash: "abc", read, skillFiles: {} },
        custom: { kind: "custom", url: "https://mcp.example.com/mcp" },
    };

    it("사람이 직접 더하는 앱은 플러그인 업로드(zip)와 커스텀 커넥터 둘뿐이고 나머지는 스토어에서 온다", () =>
    {
        expect(SELF_ADDED).toEqual(["upload", "custom"]);
        expect(Object.fromEntries(Object.entries(sources).map(([key, source]) => [key, addedFrom(source)]))).toEqual({
            listing: "store",
            connector: "store",
            org: "store",
            version: "store",
            upload: "upload",
            custom: "custom",
        });
    });

    it("조직이 만든 앱(등록 줄 org)도 앱 화면에서는 따로 가르지 않고 스토어에서 온 앱이다", () =>
    {
        expect(addedFrom({ kind: "org", createdBy: "u-1", connectorId: "conn_notion" })).toBe("store");
    });

    it("출처가 없는 옛 줄(매니페스트를 붙여 넣은 앱)은 사람이 서버 주소로 더한 것이라 커스텀 커넥터로 본다", () =>
    {
        expect(addedFrom(undefined)).toBe("custom");
    });
});
