import { describe, expect, it } from "vitest";

import { withOrgApps, type LegacyLedger } from "./org-app-legacy";

const at = "2026-11-06T00:00:00.000Z";

const ledger = (): LegacyLedger => ({
    appInstallations: {
        "t/notion": { tenantId: "t", manifest: { id: "notion", name: "노션", server: { url: "https://mcp.notion.com/mcp" }, permissions: [] }, installedAt: at, updatedAt: at },
    },
    orgSkills: {
        "11110000-0000": { id: "11110000-0000", tenantId: "t", name: "brief", createdBy: "u", createdAt: at, archived: false },
        "22220000-0000": { id: "22220000-0000", tenantId: "t", name: "notion", createdBy: "u", createdAt: at, archived: true },
        "33330000-0000": { id: "33330000-0000", tenantId: "other", name: "brief", createdBy: "v", createdAt: at, archived: false },
    },
    turnedOff: {
        [JSON.stringify(["t", "team:x", "skill", "org:brief"])]: { tenantId: "t", seat: "team:x", kind: "skill", id: "org:brief", createdAt: at },
        [JSON.stringify(["t", "team:x", "skill", "org:gone"])]: { tenantId: "t", seat: "team:x", kind: "skill", id: "org:gone", createdAt: at },
        [JSON.stringify(["t", "team:x", "app", "notion"])]: { tenantId: "t", seat: "team:x", kind: "app", id: "notion", createdAt: at },
    },
});

describe("옛 독립 스킬 옮기기", () =>
{
    it("옮기기는 보관한 스킬까지 스킬 하나마다 조직 앱 하나를 만들고, 스킬은 그 앱을 가리킨다", () =>
    {
        const moved = withOrgApps(ledger());

        expect(moved.orgSkills["11110000-0000"]?.appId).toBe("brief");
        expect(moved.appInstallations["t/brief"]).toEqual({ tenantId: "t", manifest: { id: "brief", name: "brief", permissions: [] }, source: { kind: "org", createdBy: "u" }, installedAt: at, updatedAt: at });
        expect(moved.orgSkills["22220000-0000"]?.appId).toBe("notion-2222");
        expect(moved.appInstallations["t/notion-2222"]?.source).toEqual({ kind: "org", createdBy: "u", archived: true });
        expect(moved.orgSkills["33330000-0000"]?.appId).toBe("brief");
        expect(moved.appInstallations["other/brief"]?.source).toEqual({ kind: "org", createdBy: "v" });
    });

    it("스킬 이름과 같은 번호의 앱이 이미 있으면 그 앱을 덮지 않는다 — 앱 번호는 도구 이름과 「항상 허용」 규칙에 남는다", () =>
    {
        expect(withOrgApps(ledger()).appInstallations["t/notion"]?.manifest.name).toBe("노션");
    });

    it("끈 줄 org:<이름> 은 옮긴 이름 <앱 번호>:<이름> 으로 바꾸고, 옮길 스킬이 없는 줄과 앱의 줄은 그대로 둔다 — 사람이 끈 스킬이 옮긴 뒤 다시 켜지지 않게", () =>
    {
        const rows = Object.values(withOrgApps(ledger()).turnedOff).map((row) => `${row.kind}:${row.id}`).sort();

        expect(rows).toEqual(["app:notion", "skill:brief:brief", "skill:org:gone"]);
        expect(Object.keys(withOrgApps(ledger()).turnedOff)).toContain(JSON.stringify(["t", "team:x", "skill", "brief:brief"]));
    });

    it("옮기기를 두 번 실행해도 조직 앱이 늘지 않고 같은 결과다 — 파일 DB 는 열 때마다 옮긴다", () =>
    {
        const once = withOrgApps(ledger());

        expect(withOrgApps(once)).toEqual(once);
    });
});
