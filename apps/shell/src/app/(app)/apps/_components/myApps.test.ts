import { describe, expect, it } from "vitest";

import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";

import { installedSubtitle, myAppRows, orgAppSubtitle } from "./myApps";

const installed = (id: string, kind: InstalledApp["kind"], description?: string): { readonly app: InstalledApp } => ({
    app: { id, name: id, server: { url: `https://${id}.example.com/mcp` }, permissions: [], granted: [], ...(kind === undefined ? {} : { kind }), ...(description === undefined ? {} : { description }) },
});

const org = (id: string, skills: number): OrgAppView => ({ id, name: id, createdBy: "u-1", createdAt: "2026-11-16T00:00:00.000Z", archived: false, connected: false, canArchive: true, canAttach: true, skills });

describe("앱의 내 항목", () =>
{
    it("조직 앱이 먼저 서고 커넥터 없는 조직 앱도 선다. 커넥터를 이은 조직 앱은 설치한 줄과 한 줄로 접힌다", () =>
    {
        const rows = myAppRows([installed("notion", "connector"), installed("brief", "org"), installed("todo", undefined)], [org("brief", 2), org("memo", 0)]);

        expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual(["org:brief", "org:memo", "installed:notion", "installed:todo"]);
        expect(rows[0]?.kind === "org" ? rows[0].installed?.app.id : undefined).toBe("brief");
        expect(rows[1]?.kind === "org" ? rows[1].installed : "x").toBeUndefined();
    });

    it("회색 글은 출처의 이름이 앞에 서고, 조직 앱은 든 스킬의 수를 적는다", () =>
    {
        expect([orgAppSubtitle(3), orgAppSubtitle(0)]).toEqual(["조직 앱 · 스킬 3개", "조직 앱"]);
        expect(installedSubtitle(installed("notion", "connector").app)).toBe("커넥터");
        expect(installedSubtitle(installed("cards", "listing", "할 일을 카드로").app)).toBe("스토어 앱 · 할 일을 카드로");
        expect(installedSubtitle(installed("todo", "pasted").app)).toBe("https://todo.example.com/mcp");
    });
});
