import { readReviewDraft, type AppBundle, type AppVersion, type BundlePublication, type ReviewDraft } from "@os-playground/apps";

import { removeApp } from "./app-events";
import { myPublisher } from "./connectors";
import { systemKernel, type KernelConfig } from "./config";

/**
 * 제출 전 판의 리뷰 초안과 초안(판) 지우기(7c-3, ChatGPT 의 제출과 같게).
 *
 * ⚠ **초안에는 묶음(ZIP)이 비워 둔 릴리스 노트 · 데모 영상만 적는다.** 케이스 · 나라 · 번역은 묶음이 정하고, ZIP 에 적힌 릴리스 노트 · 영상은 제출할 때
 *    초안보다 이긴다(`reviewInfoOf`). 리뷰 계정은 초안에 두지 않는다.
 * ⚠ **지울 수 있는 판은 그 앱의 맨 최신 판이고 아직 내지 않은 것뿐이다.** 그 판을 써 보기로 설치한 조직이 있으면 그 설치도 함께 걷는다
 *    (`listVersionInstallations`, 조직을 가리지 않는 읽기를 이 길만 쓴다). 제출 · 게시된 판은 심사 기록과 스토어가 가리켜 지우지 않는다.
 * ⚠ **판을 먼저 지우고, 지웠을 때만 설치를 걷는다.** 그사이 제출이 끼면 장부가 지우기를 거절해 설치는 그대로 남는다. 남의 조직의 설치는 부른 사람이
 *    아니라 그 조직의 시스템(`app-store`)으로 걷는다. 조직은 장부의 설치 줄이 정한다.
 */
type Owned = { readonly ok: true; readonly version: AppVersion; readonly bundle: AppBundle } | { readonly ok: false };

/** 부른 사람의 프로필이 그 판의 묶음을 가졌는가. 아니면 없는 판으로 답한다 */
const ownVersion = async (versionId: string, config: KernelConfig): Promise<Owned> =>
{
    const [publisher, version] = await Promise.all([myPublisher(config), config.store.getVersion(versionId)]);
    const bundle = version === undefined ? undefined : await config.store.getBundle(version.bundleId);

    return publisher === undefined || version === undefined || bundle === undefined || bundle.publisherId !== publisher.id ? { ok: false } : { ok: true, version, bundle };
};

export interface DraftView
{
    /** 저장한 초안. 없으면 아직 적지 않았다 */
    readonly draft?: ReviewDraft;
    /** 묶음이 정한 게시의 칸(나라 · 번역 · 릴리스 노트 · 데모 영상). 이 칸이 생기기 전에 올린 판이면 비어 있다 */
    readonly publication: BundlePublication;
}

const EMPTY: BundlePublication = { countries: [], translations: {} };

/** 판의 리뷰 초안과 묶음이 정한 칸. 남의 판이면 `undefined` 다 */
export const reviewDraftView = async (versionId: string, config: KernelConfig): Promise<DraftView | undefined> =>
{
    const owned = await ownVersion(versionId, config);

    if (!owned.ok)
    {
        return undefined;
    }

    const draft = await config.store.getReviewDraft(versionId);

    return { ...(draft === undefined ? {} : { draft }), publication: owned.version.read.publication ?? EMPTY };
};

export type DraftSave = { readonly ok: true; readonly draft: ReviewDraft } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/** 리뷰 초안을 저장한다. 남의 판이면 404, 이미 낸 판이면 409 다 */
export const saveReviewDraft = async (versionId: string, input: unknown, config: KernelConfig, now: Date = new Date()): Promise<DraftSave> =>
{
    const owned = await ownVersion(versionId, config);

    if (!owned.ok)
    {
        return { ok: false, status: 404, reason: "버전을 찾지 못했어요." };
    }

    if ((await config.store.submissionOfVersion(versionId)) !== undefined)
    {
        return { ok: false, status: 409, reason: "이미 낸 버전은 고칠 수 없어요. 새 버전으로 올려 주세요." };
    }

    const read = readReviewDraft(input);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: read.reason };
    }

    const draft = await config.store.saveReviewDraft({ versionId, ...read.value, now: now.toISOString() });

    return draft === undefined ? { ok: false, status: 404, reason: "버전을 찾지 못했어요." } : { ok: true, draft };
};

export type DraftDelete = { readonly ok: true; readonly uninstalled: number } | { readonly ok: false; readonly status: 404 | 409; readonly reason: string };

/** 최신 판(아직 내지 않은 것)을 지운다. 그 판의 써 보기 설치도 걷는다 */
export const deleteDraftVersion = async (versionId: string, config: KernelConfig): Promise<DraftDelete> =>
{
    const owned = await ownVersion(versionId, config);

    if (!owned.ok)
    {
        return { ok: false, status: 404, reason: "버전을 찾지 못했어요." };
    }

    const [submission, listing, versions] = await Promise.all([
        config.store.submissionOfVersion(versionId),
        config.store.listingOfBundle(owned.bundle.id),
        config.store.listVersions(owned.bundle.id),
    ]);

    if (submission !== undefined || listing?.versionId === versionId)
    {
        return { ok: false, status: 409, reason: "이미 낸 버전은 지울 수 없어요." };
    }

    if (versions[0]?.id !== versionId)
    {
        return { ok: false, status: 409, reason: "최신 버전만 지울 수 있어요." };
    }

    if (!(await config.store.deleteVersion(versionId)))
    {
        return { ok: false, status: 409, reason: "이미 낸 버전은 지울 수 없어요." };
    }

    const installed = await config.store.listVersionInstallations(versionId);

    for (const row of installed)
    {
        await removeApp(row.appId, systemKernel(row.tenantId, "app-store", config));
    }

    return { ok: true, uninstalled: installed.length };
};
