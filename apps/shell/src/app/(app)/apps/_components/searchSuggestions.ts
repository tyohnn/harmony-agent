import type { ConnectionInfo } from "@/components/apps/connection";
import type { InstalledApp } from "@/lib/installedApps";
import type { OrgAppView } from "@/lib/orgAppsApi";
import { paths } from "@/lib/paths";
import { logoSrc, type StandaloneSkillView, type StoreAppView, type StoreConnectorRow } from "@/lib/store";

import { appLine, matchesChip, myAppRows, sourceHintsOf, type AppContent, type KindChip } from "./myApps";
import { storeEntries } from "./storeEntries";

/**
 * 「앱」 위 줄 검색칸의 드롭다운(2026-11-17, 실물 Claude 의 플러그인 검색). 글을 치면 검색칸 바로 아래에 맞는 앱이 위에서 다섯 개까지 서고,
 * 줄을 누르면 그 앱의 상세로 간다. 맨 아래 「모든 결과 보기」는 지금처럼 `?q=` 로 거른 목록이다.
 *
 * ⚠ 후보는 설치한 앱(내 앱의 줄) → 스토어 앱 → 카탈로그 커넥터 → 스토어의 독립 스킬 차례다. 같은 상세로 가는 줄은 앞의 것 하나만 남아
 *    설치한 스토어 앱은 내 앱의 줄로 선다. 설치한 목록을 받았으면 설치한 커넥터의 카탈로그 줄은 뺀다(연결의 앱 번호가 슬러그와 달라 상세로 견줄 수 없다).
 * ⚠ 줄의 회색 글은 내 앱 · 많이 쓰는 앱과 같은 「무엇이 들었나 · 출처」다(`myApps.ts` 의 `appLine`).
 */
export interface Suggestion
{
    readonly key: string;
    readonly name: string;
    readonly description: string | undefined;
    readonly href: string;
    readonly logo: string | undefined;
    readonly content: AppContent;
    readonly line: string;
}

export const SUGGESTION_LIMIT = 5;

/** 후보를 지을 값. 서버가 「앱」 화면과 함께 읽어 넘기고, 읽지 못한 목록은 `undefined` 다 */
export interface SearchSources
{
    readonly installed: ReadonlyArray<{ readonly app: InstalledApp; readonly connection: ConnectionInfo | undefined }> | undefined;
    readonly orgApps: ReadonlyArray<OrgAppView> | undefined;
    readonly storeApps: ReadonlyArray<StoreAppView> | undefined;
    readonly storeConnectors: ReadonlyArray<StoreConnectorRow> | undefined;
    readonly standalone: ReadonlyArray<StandaloneSkillView> | undefined;
}

/** 「앱」 첫 화면 · 「내 앱」이 읽은 값(설치한 앱은 `apps`)을 후보의 재료로 옮긴다 */
export const searchSourcesOf = (data: Omit<SearchSources, "installed"> & { readonly apps: SearchSources["installed"] }): SearchSources => ({
    installed: data.apps,
    orgApps: data.orgApps,
    storeApps: data.storeApps,
    storeConnectors: data.storeConnectors,
    standalone: data.standalone,
});

export const searchCandidates = (sources: SearchSources, viewer: string | undefined): ReadonlyArray<Suggestion> =>
{
    const { hints, myConnectors } = sourceHintsOf(sources.storeApps, sources.storeConnectors, viewer);
    const mine = myAppRows(sources.installed ?? [], sources.orgApps ?? [], hints, myConnectors).map((row): Suggestion => ({
        key: `mine:${row.id}`,
        name: row.name,
        description: row.installed?.app.description,
        href: row.href,
        logo: logoSrc(row.installed?.app.logo),
        content: row.content,
        line: row.line,
    }));
    const store = storeEntries({
        apps: sources.storeApps ?? [],
        connectors: sources.storeConnectors ?? [],
        logoOf: (row) => logoSrc(row.logo),
        hrefOf: paths.app,
        keepInstalled: { apps: true, connectors: sources.installed === undefined },
    }).map((entry): Suggestion => ({ key: entry.key, name: entry.name, description: entry.description, href: entry.href, logo: entry.logo, content: entry.content, line: entry.line }));
    const skills = (sources.standalone ?? []).map((row): Suggestion => ({
        key: `skill:${row.id}`,
        name: row.name,
        description: row.description,
        href: paths.app(row.id),
        logo: undefined,
        content: "skills",
        line: appLine("skills", row.publisherName),
    }));
    const seen = new Set<string>();

    return [...mine, ...store, ...skills].filter((row) =>
    {
        if (seen.has(row.href))
        {
            return false;
        }

        seen.add(row.href);

        return true;
    });
};

/** 맞는 자리: 이름이 검색어로 시작 → 이름의 가운데 → 설명에만. 맞지 않으면 `undefined` 다 */
const rankOf = (row: Suggestion, needle: string): number | undefined =>
{
    const name = row.name.toLowerCase();

    if (name.startsWith(needle))
    {
        return 0;
    }

    if (name.includes(needle))
    {
        return 1;
    }

    return row.description?.toLowerCase().includes(needle) === true ? 2 : undefined;
};

/** 검색어(대소문자 무시)와 갈래 칩으로 고르고, 맞는 자리 차례로 세워(같은 자리면 후보의 차례) 앞의 몇 개만 남긴다 */
export const pickSuggestions = (candidates: ReadonlyArray<Suggestion>, query: string, chip: KindChip, limit = SUGGESTION_LIMIT): ReadonlyArray<Suggestion> =>
{
    const needle = query.trim().toLowerCase();

    if (needle === "")
    {
        return [];
    }

    return candidates
        .filter((row) => matchesChip(row.content, chip))
        .flatMap((row, index) =>
        {
            const rank = rankOf(row, needle);

            return rank === undefined ? [] : [{ row, rank, index }];
        })
        .sort((a, b) => a.rank - b.rank || a.index - b.index)
        .slice(0, limit)
        .map((entry) => entry.row);
};

/** 로고가 없을 때의 얼굴. 스킬만 든 앱은 스킬 아이콘, 나머지는 이름의 첫 글자 타일이다 */
export const fallbackLook = (content: AppContent): "skill" | "tile" => (content === "skills" ? "skill" : "tile");
