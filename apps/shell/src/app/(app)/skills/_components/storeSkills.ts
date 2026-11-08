/**
 * 사용자 지정 › 스킬 › 스토어의 줄. 게시된 앱(`StoreAppView`)마다 담긴 스킬을 한 목록으로 펼치고 검색어로 거른다.
 * 스킬은 앱에 담겨 오므로 줄 하나가 앱 하나를 가리킨다(설치는 앱으로 한다).
 */
interface StoreAppSource
{
    readonly listing: { readonly slug: string };
    readonly read: {
        readonly displayName: string;
        readonly skills: ReadonlyArray<{ readonly name: string; readonly description: string }>;
    };
    readonly publisherName: string;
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
}

/** 앱의 차례를 지키며 스킬마다 한 줄로 펼친다. 스킬이 없는 앱은 줄이 없다 */
export const expandSkills = (apps: ReadonlyArray<StoreAppSource>): ReadonlyArray<StoreSkill> =>
    apps.flatMap((app) => app.read.skills.map((skill) => ({
        appSlug: app.listing.slug,
        appName: app.read.displayName,
        publisher: app.publisherName,
        name: skill.name,
        description: skill.description,
        installed: app.installed !== undefined,
    })));

/** 스킬 이름 · 설명 · 앱 이름에 검색어가 들어 있는 줄만 남긴다(대소문자 무시, 앞뒤 공백 무시) */
export const filterSkills = (skills: ReadonlyArray<StoreSkill>, query: string): ReadonlyArray<StoreSkill> =>
{
    const needle = query.trim().toLowerCase();

    return needle === ""
        ? skills
        : skills.filter((skill) => [skill.name, skill.description, skill.appName].some((text) => text.toLowerCase().includes(needle)));
};
