import { Schema } from "effect";

import { GET as listingsGet } from "@/app/api/skill-listings/route";
import { GET as reviewGet } from "@/app/api/skill-listings/review/route";
import { GET as skillGet } from "@/app/api/skills/[id]/route";
import { GET as standaloneFilesGet } from "@/app/api/store/skills/[id]/files/route";
import { GET as skillUsageGet } from "@/app/api/store/skill-usage/route";
import { GET as standaloneListGet } from "@/app/api/store/skills/route";
import { GET as storeAppsGet } from "@/app/api/store/apps/route";
import { paths } from "@/lib/paths";
import { activeListing, ReviewQueue, SkillDetail, StandaloneFiles } from "@/lib/skillsApi";
import { SkillListingRow, StandaloneSkillView, StoreAppView, StoreSkillUsage } from "@/lib/store";

import { readRoute } from "../../_lib/route";

/**
 * 스킬 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못한 값은 `undefined` 다. 화면이 한 줄로 알린다(심사 대기는 서지 않는다 — 심사자가 아니면 창구가 403 이라 늘 읽지 못한다).
 * ⚠ 스킬의 목록 화면은 「앱」 한 곳으로 옮겼다(2026-11-16). 직접 만든 스킬은 조직 앱의 페이지가(`apps/_lib/loadOrgApp.ts`), 앱의 스킬은 설치한 앱의 줄이 보인다.
 */
export interface StoreSkills
{
    readonly kind: "store";
    /** 게시된 앱. 읽지 못했으면 `undefined` 다 */
    readonly apps: ReadonlyArray<StoreAppView> | undefined;
    /** 게시된 독립 스킬. 읽지 못하면 앱의 스킬만 보인다 */
    readonly standalone: ReadonlyArray<StandaloneSkillView>;
    readonly popularity: Readonly<Record<string, number>>;
}

const valueOf = <A>(sent: { readonly ok: true; readonly value: A } | { readonly ok: false }): A | undefined => (sent.ok ? sent.value : undefined);

/** 심사 대기. 심사자가 아니면 창구가 403 이라 `undefined` 다. 「앱」의 내 항목이 맨 위에 세운다 */
export const loadReviewQueue = async (): Promise<ReviewQueue | undefined> => valueOf(await readRoute(ReviewQueue, reviewGet, paths.skillReviewApi(), { params: {} }));

/** 「앱」 스토어의 스킬 갈래: 게시된 앱 · 독립 스킬 · 설치 수 */
export const loadStoreSkills = async (): Promise<StoreSkills> =>
{
    const [apps, standalone, usage] = await Promise.all([
        readRoute(Schema.Array(StoreAppView), storeAppsGet, paths.storeAppsApi(), { params: {} }),
        readRoute(Schema.Array(StandaloneSkillView), standaloneListGet, paths.storeStandaloneListApi(), { params: {} }),
        readRoute(StoreSkillUsage, skillUsageGet, paths.storeSkillUsageApi(), { params: {} }),
    ]);

    return { kind: "store", apps: valueOf(apps), standalone: valueOf(standalone) ?? [], popularity: valueOf(usage)?.popularity ?? {} };
};

/** 조직 앱에 든 스킬 하나(2026-11-17, 앱 상세의 「파일」 탭): 스킬과 버전 · 스토어의 게시 상태 */
export interface OrgSkillEntry
{
    readonly detail: SkillDetail;
    readonly listing: SkillListingRow | undefined;
}

/**
 * 조직 앱에 든 스킬들. 스킬마다의 상세를 함께 읽고 게시 목록은 한 번만 읽어 스킬마다 거른다. 읽지 못한 스킬은 빠진다.
 * ⚠ 줄마다 한 건씩 기다리지 않는다(`Promise.all`).
 */
export const loadOrgSkills = async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<OrgSkillEntry>> =>
{
    const [details, listings] = await Promise.all([
        Promise.all(ids.map((id) => readRoute(SkillDetail, skillGet, paths.skillApi(id), { params: { id } }))),
        ids.length === 0 ? undefined : readRoute(Schema.Array(SkillListingRow), listingsGet, paths.skillListingsApi(), { params: {} }),
    ]);

    return details.flatMap((sent) => (sent.ok ? [{ detail: sent.value, listing: listings?.ok === true ? activeListing(listings.value, sent.value.id) : undefined }] : []));
};

/** 스토어에 게시된 독립 스킬 하나와 그 파일(게시 줄 번호의 앱 상세). 목록에서 찾아 읽고, 없으면 `row` 가 `undefined` 다. 파일을 읽지 못하면 `files` 가 `undefined` 다 */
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
