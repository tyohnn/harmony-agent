import type { StoreAppView, StoreConnectorRow } from "@/lib/store";

import { appLine, contentOf, matchesChip, type AppContent, type KindChip } from "./myApps";

/**
 * 「앱」 첫 화면의 「많이 쓰는 앱」(2026-11-17, 실물 Claude 의 Most used). 스토어의 앱과 커넥터 카탈로그를 한 목록으로 섞어 두 칸 격자에 세운다.
 *
 * ⚠ 이미 설치한 것은 빼고(「내 앱」에 선다), 스토어 앱은 설치한 조직이 많은 차례, 그다음 커넥터가 카탈로그의 차례로 선다.
 *    커넥터는 모든 조직의 설치 수를 싣지 않아 앱 뒤에 둔다.
 * ⚠ 줄의 회색 글은 내 앱과 같은 「무엇이 들었나 · 출처」다. 스토어 앱의 출처는 만든 곳, 커넥터는 「기본 제공」 · 「내 커넥터」다.
 */
export interface StoreEntry
{
    readonly key: string;
    readonly name: string;
    readonly href: string;
    readonly logo: string | undefined;
    readonly description: string | undefined;
    readonly content: AppContent;
    readonly line: string;
}

export const POPULAR_ENTRIES = 8;

export const storeEntries = (input: {
    readonly apps: ReadonlyArray<StoreAppView>;
    readonly connectors: ReadonlyArray<StoreConnectorRow>;
    readonly logoOf: (row: StoreAppView) => string | undefined;
    /** 상세의 주소. 스토어 앱과 커넥터 모두 그 슬러그의 앱 상세다 */
    readonly hrefOf: (slug: string) => string;
    /** 설치한 것도 남긴다(검색칸의 드롭다운). 비우면 빼고 「많이 쓰는 앱」만 남는다 */
    readonly keepInstalled?: { readonly apps: boolean; readonly connectors: boolean };
}): ReadonlyArray<StoreEntry> =>
{
    const keep = input.keepInstalled ?? { apps: false, connectors: false };
    const apps = [...input.apps]
        .filter((row) => keep.apps || row.installed === undefined)
        .sort((a, b) => b.installs - a.installs)
        .map((row): StoreEntry =>
        {
            const content = contentOf({ connector: true, skills: row.read.skills.length });

            return { key: `app:${row.listing.slug}`, name: row.read.displayName, href: input.hrefOf(row.listing.slug), logo: input.logoOf(row), description: row.read.description, content, line: appLine(content, row.publisherName) };
        });
    const connectors = input.connectors
        .filter((row) => keep.connectors || !row.installed)
        .map((row): StoreEntry => ({
            key: `connector:${row.connector.slug}`,
            name: row.connector.name,
            href: input.hrefOf(row.connector.slug),
            logo: row.connector.logo,
            description: row.connector.description,
            content: "connector",
            line: appLine("connector", row.mine ? "내 커넥터" : "기본 제공"),
        }));

    return [...apps, ...connectors];
};

/** 칩과 검색으로 거르고 앞의 몇 개만 남긴다 */
export const popularEntries = (entries: ReadonlyArray<StoreEntry>, chip: KindChip, query: string, limit = POPULAR_ENTRIES): ReadonlyArray<StoreEntry> =>
{
    const needle = query.trim().toLowerCase();

    return entries.filter((entry) => matchesChip(entry.content, chip) && (needle === "" || entry.name.toLowerCase().includes(needle))).slice(0, limit);
};
