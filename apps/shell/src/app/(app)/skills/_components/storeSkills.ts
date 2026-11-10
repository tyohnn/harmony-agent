/**
 * 사용자 지정 › 스킬 › 스토어의 줄. 게시된 앱(`StoreAppView`)마다 담긴 스킬을 한 목록으로 펼치고 검색어로 거른다.
 * 스킬은 앱에 담겨 오므로 줄 하나가 앱 하나를 가리킨다(설치는 앱으로 한다).
 */
import { readCategories } from "@os-playground/apps";

import type { AppLogoView } from "@/lib/store";

type AppLogo = typeof AppLogoView.Type;

interface StoreAppSource
{
    readonly listing: { readonly slug: string; readonly publishedAt: string };
    readonly read: {
        readonly displayName: string;
        readonly description?: string;
        readonly category?: string;
        readonly categories?: ReadonlyArray<string>;
        readonly skills: ReadonlyArray<{ readonly name: string; readonly description: string }>;
    };
    readonly publisherName: string;
    readonly installs: number;
    readonly logo?: AppLogo;
    readonly installed?: unknown;
}

export interface StoreSkill
{
    /** 앱의 스킬인지 독립 스킬인지 */
    readonly kind: "app" | "standalone";
    /** 앱의 스킬이면 앱 번호(slug), 독립 스킬이면 게시 줄의 번호 */
    readonly appSlug: string;
    readonly appName: string;
    readonly publisher: string;
    readonly name: string;
    readonly description: string;
    readonly installed: boolean;
    /** 묶음에 든 스킬의 수 */
    readonly skillCount: number;
    /** 표 안의 카테고리, 네 개까지 */
    readonly categories: ReadonlyArray<string>;
    /** 묶음에 든 스킬의 이름들. 검색이 함께 본다 */
    readonly skillNames: ReadonlyArray<string>;
    /** 그 앱의 설치 수. 스킬은 앱으로 설치하므로 앱의 수를 그대로 쓴다 */
    readonly installs: number;
    /** 그 앱을 스토어에 게시한 때(ISO) */
    readonly publishedAt: string;
    /** 모든 조직의 최근 30일 호출 수(`withPopularity` 가 채운다). 기록이 없으면 없다 */
    readonly runs?: number;
    /** 그 앱의 로고 그림. 없으면 스킬 아이콘이 선다 */
    readonly logo?: AppLogo;
}

export type StoreSort = "popular" | "installs" | "recent" | "name";

export const STORE_SORTS: ReadonlyArray<{ readonly value: StoreSort; readonly label: string }> = [
    { value: "popular", label: "많이 사용됨" },
    { value: "installs", label: "설치 많은 순" },
    { value: "recent", label: "최근 추가됨" },
    { value: "name", label: "이름" },
];

/** 탐색의 첫 화면에서 묶음마다 보이는 줄 수. 「모두 보기」는 그 묶음 전체다 */
export const EXPLORE_LIMIT = 6;

/**
 * 스킬이 든 앱마다 한 줄이다(실물 Claude 의 카드도 스킬 묶음 하나다). 줄의 이름은 앱 이름이고, 설명은 앱의 설명(없으면 첫 스킬의 설명)이다.
 * 스킬이 없는 앱은 줄이 없다. 앱의 차례를 지킨다.
 */
export const expandSkills = (apps: ReadonlyArray<StoreAppSource>): ReadonlyArray<StoreSkill> =>
    apps.filter((app) => app.read.skills.length > 0).map((app) => ({
        kind: "app" as const,
        appSlug: app.listing.slug,
        appName: app.read.displayName,
        publisher: app.publisherName,
        name: app.read.displayName,
        description: app.read.description ?? app.read.skills[0]?.description ?? "",
        skillCount: app.read.skills.length,
        categories: readCategories(app.read),
        skillNames: app.read.skills.map((skill) => skill.name),
        installed: app.installed !== undefined,
        installs: app.installs,
        publishedAt: app.listing.publishedAt,
        ...(app.logo === undefined ? {} : { logo: app.logo }),
    }));

/** 스토어에 게시된 독립 스킬을 탐색의 줄로 옮긴다. 설치 수는 추가한 조직의 수이고 「설치됨」은 이 조직이 추가한 것이다 */
export const expandStandalone = (rows: ReadonlyArray<{ readonly id: string; readonly name: string; readonly description: string; readonly categories: ReadonlyArray<string>; readonly publisherName: string; readonly publishedAt: string; readonly adds: number; readonly added: boolean }>): ReadonlyArray<StoreSkill> =>
    rows.map((row) => ({
        kind: "standalone" as const,
        appSlug: row.id,
        appName: row.name,
        publisher: row.publisherName,
        name: row.name,
        description: row.description,
        skillCount: 1,
        skillNames: [row.name],
        categories: row.categories,
        installed: row.added,
        installs: row.adds,
        publishedAt: row.publishedAt,
    }));

/** 정렬은 새 목록을 준다. 같은 값이면 이름 차례를 따라 늘 같은 순서로 선다 */
export const sortSkills = (skills: ReadonlyArray<StoreSkill>, sort: StoreSort): ReadonlyArray<StoreSkill> =>
    [...skills].sort((left, right) =>
    {
        const byName = left.name.localeCompare(right.name, "ko");

        if (sort === "name")
        {
            return byName;
        }

        const gap = sort === "popular" ? (right.runs ?? 0) - (left.runs ?? 0) : sort === "installs" ? right.installs - left.installs : right.publishedAt.localeCompare(left.publishedAt);

        return gap === 0 ? byName : gap;
    });

/** 탐색의 첫 화면의 두 묶음: 「새 Skills」(최근 게시 차례)와 「가장 많이 설치된 Skills」(설치 차례). `more` 는 줄이 한도를 넘어 「모두 보기」가 서는지다 */
export const exploreSections = (skills: ReadonlyArray<StoreSkill>): ReadonlyArray<{ readonly key: "new" | "popular"; readonly title: string; readonly all: ReadonlyArray<StoreSkill> }> => [
    { key: "new", title: "새 Skills", all: sortSkills(skills, "recent") },
    { key: "popular", title: "가장 많이 설치된 Skills", all: sortSkills(skills, "installs") },
];

/** 이름 · 설명 · 묶음에 든 스킬 이름에 검색어가 들어 있는 줄만 남긴다(대소문자 무시, 앞뒤 공백 무시) */
export const filterSkills = (skills: ReadonlyArray<StoreSkill>, query: string): ReadonlyArray<StoreSkill> =>
{
    const needle = query.trim().toLowerCase();

    return needle === ""
        ? skills
        : skills.filter((skill) => [skill.name, skill.description, skill.appName, ...skill.skillNames].some((text) => text.toLowerCase().includes(needle)));
};

/** 고른 카테고리를 가진 줄만 남긴다. 고르지 않으면(「모든 카테고리」) 전부다 */
export const filterByCategory = (skills: ReadonlyArray<StoreSkill>, category: string | undefined): ReadonlyArray<StoreSkill> =>
    category === undefined ? skills : skills.filter((skill) => skill.categories.includes(category));

/** 탐색 맨 위 추천 배너에 설 줄: 아직 설치하지 않은 줄 가운데 설치 수 1위. 같으면 이름 차례. 모두 설치했거나 줄이 없으면 배너도 없다 */
export const featured = (skills: ReadonlyArray<StoreSkill>): StoreSkill | undefined => sortSkills(skills.filter((skill) => !skill.installed), "installs")[0];

/** 줄마다 모든 조직의 호출 수를 붙인다. 열쇠는 앱 번호다 */
export const withPopularity = (skills: ReadonlyArray<StoreSkill>, popularity: Readonly<Record<string, number>>): ReadonlyArray<StoreSkill> =>
    skills.map((skill) => (skill.kind !== "app" || popularity[skill.appSlug] === undefined ? skill : { ...skill, runs: popularity[skill.appSlug] }));
