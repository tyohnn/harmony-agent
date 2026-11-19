import { describe, expect, it } from "vitest";

import type { AppInstallation } from "@os-playground/apps";

import { withoutOrgScoped, type LegacyCredential } from "./person-only-legacy";

const at = "2026-11-05T00:00:00.000Z";

const install = (appId: string, source?: AppInstallation["source"]): AppInstallation => ({
    tenantId: "t",
    manifest: { id: appId, name: appId, permissions: [] },
    installedAt: at,
    updatedAt: at,
    ...(source === undefined ? {} : { source }),
});

const credential = (appId: string, holder?: string): LegacyCredential => ({
    tenantId: "t",
    appId,
    status: "connected",
    createdAt: at,
    updatedAt: at,
    ...(holder === undefined ? {} : { holder }),
});

/**
 * 파일 DB 에 남은 조직 단위의 옛 줄(2026-11-18). Postgres 는 마이그레이션이 같은 줄을 지운다.
 */
describe("조직 단위의 옛 줄 걷기", () =>
{
    it("설치 줄은 조직 앱의 등록 줄만 남기고, 금고 줄은 주인이 사람인 줄만 남긴다. 주인을 적기 전의 줄도 걷는다", () =>
    {
        const ledger = {
            appInstallations: {
                "t/linear": install("linear", { kind: "listing", listingId: "l1", versionId: "v1" }),
                "t/pasted": install("pasted"),
                "t/brand": install("brand", { kind: "org", createdBy: "u1" }),
            },
            appCredentials: {
                "t/linear": credential("linear"),
                "t/linear/org": credential("linear", "org"),
                "t/linear/team:x": credential("linear", "team:x"),
                "t/linear/agent:d1": credential("linear", "agent:d1"),
                "t/linear/person:u1": credential("linear", "person:u1"),
            },
        };

        const cleaned = withoutOrgScoped(ledger);

        expect(Object.keys(cleaned.appInstallations)).toEqual(["t/brand"]);
        expect(Object.keys(cleaned.appCredentials)).toEqual(["t/linear/person:u1"]);
        expect(withoutOrgScoped({ ...ledger, ...cleaned })).toEqual(cleaned);
    });
});
