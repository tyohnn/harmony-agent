import { Schema } from "effect";

import { GET as appsGet } from "@/app/api/apps/route";
import { GET as listingsGet } from "@/app/api/skill-listings/route";
import { GET as reviewGet } from "@/app/api/skill-listings/review/route";
import { GET as skillGet } from "@/app/api/skills/[id]/route";
import { GET as standaloneFilesGet } from "@/app/api/store/skills/[id]/files/route";
import { GET as skillsGet } from "@/app/api/skills/route";
import { GET as skillUsageGet } from "@/app/api/store/skill-usage/route";
import { GET as standaloneListGet } from "@/app/api/store/skills/route";
import { GET as storeAppsGet } from "@/app/api/store/apps/route";
import { paths } from "@/lib/paths";
import { activeListing, InstalledSkills, ReviewQueue, SkillDetail, SkillRow, StandaloneFiles } from "@/lib/skillsApi";
import { SkillListingRow, StandaloneSkillView, StoreAppView, StoreSkillUsage } from "@/lib/store";

import { readRoute } from "../../_lib/route";

/**
 * 스킬 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못한 값은 `undefined` 다. 화면이 한 줄로 알린다(심사 대기는 서지 않는다 — 심사자가 아니면 창구가 403 이라 항상 읽지 못한다).
 * ⚠ 「사용자 지정 › 스킬」은 지금 보는 쪽(내 항목 · 탐색)의 값만 읽는다.
 */
export interface MySkills
{
    readonly kind: "mine";
    /** 직접 만든 스킬 */
    readonly skills: ReadonlyArray<SkillRow> | undefined;
    /** 설치한 앱 가운데 스킬이 든 것 */
    readonly apps: ReadonlyArray<InstalledSkills> | undefined;
    /** 심사 대기. 심사자가 아니면 `undefined` 다 */
    readonly queue: ReviewQueue | undefined;
}

export interface StoreSkills
{
    readonly kind: "store";
    /** 게시된 앱. 읽지 못했으면 `undefined` 다 */
    readonly apps: ReadonlyArray<StoreAppView> | undefined;
    /** 게시된 독립 스킬. 읽지 못하면 앱의 스킬만 보인다 */
    readonly standalone: ReadonlyArray<StandaloneSkillView>;
    readonly popularity: Readonly<Record<string, number>>;
}

export type SkillsData = MySkills | StoreSkills;

const valueOf = <A>(sent: { readonly ok: true; readonly value: A } | { readonly ok: false }): A | undefined => (sent.ok ? sent.value : undefined);

const loadMine = async (): Promise<MySkills> =>
{
    const [skills, apps, queue] = await Promise.all([
        readRoute(Schema.Array(SkillRow), skillsGet, paths.skillsApi(), { params: {} }),
        readRoute(Schema.Array(InstalledSkills), appsGet, paths.appsApi(), { params: {} }),
        readRoute(ReviewQueue, reviewGet, paths.skillReviewApi(), { params: {} }),
    ]);

    return { kind: "mine", skills: valueOf(skills), apps: valueOf(apps), queue: valueOf(queue) };
};

const loadStore = async (): Promise<StoreSkills> =>
{
    const [apps, standalone, usage] = await Promise.all([
        readRoute(Schema.Array(StoreAppView), storeAppsGet, paths.storeAppsApi(), { params: {} }),
        readRoute(Schema.Array(StandaloneSkillView), standaloneListGet, paths.storeStandaloneListApi(), { params: {} }),
        readRoute(StoreSkillUsage, skillUsageGet, paths.storeSkillUsageApi(), { params: {} }),
    ]);

    return { kind: "store", apps: valueOf(apps), standalone: valueOf(standalone) ?? [], popularity: valueOf(usage)?.popularity ?? {} };
};

export const loadSkillsData = (view: "mine" | "store"): Promise<SkillsData> => (view === "mine" ? loadMine() : loadStore());

/** 스킬 하나. 없거나 볼 수 없으면(404) `missing`, 그 밖의 실패는 `failed` 다 */
export type SkillPage =
    | { readonly kind: "found"; readonly detail: SkillDetail; readonly listing: SkillListingRow | undefined }
    | { readonly kind: "missing" }
    | { readonly kind: "failed" };

export const loadSkill = async (id: string): Promise<SkillPage> =>
{
    const [detail, listings] = await Promise.all([
        readRoute(SkillDetail, skillGet, paths.skillApi(id), { params: { id } }),
        readRoute(Schema.Array(SkillListingRow), listingsGet, paths.skillListingsApi(), { params: {} }),
    ]);

    if (!detail.ok)
    {
        return detail.status === 404 ? { kind: "missing" } : { kind: "failed" };
    }

    return { kind: "found", detail: detail.value, listing: listings.ok ? activeListing(listings.value, id) : undefined };
};

/** 스토어에 게시된 독립 스킬 하나와 그 파일. 목록에서 찾아 읽고, 없으면 `row` 가 `undefined` 다. 파일을 읽지 못하면 `files` 가 `undefined` 다 */
export interface StandalonePage
{
    readonly row: StandaloneSkillView | undefined;
    readonly files: StandaloneFiles | undefined;
}

export const loadStandalone = async (id: string): Promise<StandalonePage> =>
{
    const [rows, files] = await Promise.all([
        readRoute(Schema.Array(StandaloneSkillView), standaloneListGet, paths.storeStandaloneListApi(), { params: {} }),
        readRoute(StandaloneFiles, standaloneFilesGet, paths.storeSkillFilesApi(id), { params: { id } }),
    ]);

    return { row: valueOf(rows)?.find((each) => each.id === id), files: valueOf(files) };
};
