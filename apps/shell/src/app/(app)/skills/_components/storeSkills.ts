/**
 * 사용자 지정 › 스킬 › 스토어의 줄. 게시된 앱(`StoreAppView`)마다 담긴 스킬을 한 목록으로 펼치고 검색어로 거른다.
 * 스킬은 앱에 담겨 오므로 줄 하나가 앱 하나를 가리킨다(설치는 앱으로 한다).
 */
import type { AppLogoView } from "@/lib/store";

type AppLogo = typeof AppLogoView.Type;

interface StoreAppSource
{
    readonly listing: { readonly slug: string; readonly publishedAt: string };
    readonly read: {
        readonly displayName: string;
        readonly skills: ReadonlyArray<{ readonly name: string; readonly description: string }>;
    };
    readonly publisherName: string;
    readonly installs: number;
    readonly logo?: AppLogo;
    readonly installed?: unknown;
}

export interface StoreSkill
{
    readonly appSlug: string;
    readonly appName: string;
    readonly publisher: string;
    readonly name: string;
    readonly description: string;
    readonly installed: boolean;
    /** 그 앱의 설치 수. 스킬은 앱으로 설치하므로 앱의 수를 그대로 쓴다 */
    readonly installs: number;
    /** 그 앱을 스토어에 게시한 때(ISO) */
    readonly publishedAt: string;
    /** 그 앱의 로고 그림. 없으면 스킬 아이콘이 선다 */
    readonly logo?: AppLogo;
}

export type StoreSort = "installs" | "recent" | "name";

export const STORE_SORTS: ReadonlyArray<{ readonly value: StoreSort; readonly label: string }> = [
    { value: "installs", label: "설치 많은 순" },
    { value: "recent", label: "최근 추가됨" },
    { value: "name", label: "이름" },
];

/** 탐색의 첫 화면에서 묶음마다 보이는 줄 수. 「모두 보기」는 그 묶음 전체다 */
export const EXPLORE_LIMIT = 6;

/** 앱의 차례를 지키며 스킬마다 한 줄로 펼친다. 스킬이 없는 앱은 줄이 없다 */
export const expandSkills = (apps: ReadonlyArray<StoreAppSource>): ReadonlyArray<StoreSkill> =>
    apps.flatMap((app) => app.read.skills.map((skill) => ({
        appSlug: app.listing.slug,
        appName: app.read.displayName,
        publisher: app.publisherName,
        name: skill.name,
        description: skill.description,
        installed: app.installed !== undefined,
        installs: app.installs,
        publishedAt: app.listing.publishedAt,
        ...(app.logo === undefined ? {} : { logo: app.logo }),
    })));

/** 정렬은 새 목록을 준다. 같은 값이면 이름 차례를 따라 늘 같은 순서로 선다 */
export const sortSkills = (skills: ReadonlyArray<StoreSkill>, sort: StoreSort): ReadonlyArray<StoreSkill> =>
    [...skills].sort((left, right) =>
    {
        const byName = left.name.localeCompare(right.name, "ko");

        if (sort === "name")
        {
            return byName;
        }

        const gap = sort === "installs" ? right.installs - left.installs : right.publishedAt.localeCompare(left.publishedAt);

        return gap === 0 ? byName : gap;
    });

/** 탐색의 첫 화면의 두 묶음: 「새 Skills」(최근 게시 차례)와 「가장 많이 설치된 Skills」(설치 차례). `more` 는 줄이 한도를 넘어 「모두 보기」가 서는지다 */
export const exploreSections = (skills: ReadonlyArray<StoreSkill>): ReadonlyArray<{ readonly key: "new" | "popular"; readonly title: string; readonly all: ReadonlyArray<StoreSkill> }> => [
    { key: "new", title: "새 Skills", all: sortSkills(skills, "recent") },
    { key: "popular", title: "가장 많이 설치된 Skills", all: sortSkills(skills, "installs") },
];

/** 스킬 이름 · 설명 · 앱 이름에 검색어가 들어 있는 줄만 남긴다(대소문자 무시, 앞뒤 공백 무시) */
export const filterSkills = (skills: ReadonlyArray<StoreSkill>, query: string): ReadonlyArray<StoreSkill> =>
{
    const needle = query.trim().toLowerCase();

    return needle === ""
        ? skills
        : skills.filter((skill) => [skill.name, skill.description, skill.appName].some((text) => text.toLowerCase().includes(needle)));
};
