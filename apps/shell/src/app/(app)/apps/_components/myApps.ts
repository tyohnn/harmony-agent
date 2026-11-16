import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";

import { rowSubtitle } from "./appMeta";

/**
 * 「앱」의 내 항목(2026-11-16)은 설치한 것을 한 목록으로 보인다: 조직 앱(커넥터 없는 것도) · 커넥터 · 스토어 앱 · 붙여 넣은 앱.
 *
 * ⚠ 커넥터를 이은 조직 앱은 설치한 앱의 목록(`GET /api/apps`)에도 선다. 같은 번호는 조직 앱의 줄 하나로 접고, 설치한 줄의 연결 · 로고를 그 줄에 붙인다.
 * ⚠ 조직 앱이 먼저 서고(조직이 만든 것), 그다음 설치한 차례다.
 */
export type MyAppRow<Installed extends { readonly app: InstalledApp }> =
    | { readonly kind: "org"; readonly id: string; readonly name: string; readonly subtitle: string; readonly org: OrgAppView; readonly installed: Installed | undefined }
    | { readonly kind: "installed"; readonly id: string; readonly name: string; readonly subtitle: string; readonly installed: Installed };

const DOT = " · ";

const joined = (parts: ReadonlyArray<string | undefined>): string => parts.filter((part): part is string => part !== undefined && part.trim() !== "").join(DOT);

/** 조직 앱 줄의 회색 글: 「조직 앱 · 스킬 3개」. 스킬이 없으면 「조직 앱」이다 */
export const orgAppSubtitle = (skills: number): string => joined(["조직 앱", skills === 0 ? undefined : `스킬 ${skills}개`]);

/** 설치한 줄의 회색 글. 출처의 이름(「커넥터」 · 「스토어 앱」)이 앞에 서고, 붙여 넣은 앱은 설명이나 서버 주소다 */
export const installedSubtitle = (app: Pick<InstalledApp, "kind" | "description" | "server">): string =>
{
    switch (app.kind)
    {
        case "connector":
            return joined(["커넥터", app.description]);
        case "listing":
        case "version":
            return joined(["스토어 앱", app.description]);
        default:
            return rowSubtitle({ description: app.description, fallback: app.server.url });
    }
};

export const myAppRows = <Installed extends { readonly app: InstalledApp }>(installed: ReadonlyArray<Installed>, orgApps: ReadonlyArray<OrgAppView>): ReadonlyArray<MyAppRow<Installed>> =>
{
    const orgIds = new Set(orgApps.map((org) => org.id));

    return [
        ...orgApps.map((org): MyAppRow<Installed> => ({ kind: "org", id: org.id, name: org.name, subtitle: orgAppSubtitle(org.skills), org, installed: installed.find((row) => row.app.id === org.id) })),
        ...installed
            .filter((row) => !orgIds.has(row.app.id) && row.app.kind !== "org")
            .map((row): MyAppRow<Installed> => ({ kind: "installed", id: row.app.id, name: row.app.name, subtitle: installedSubtitle(row.app), installed: row })),
    ];
};
