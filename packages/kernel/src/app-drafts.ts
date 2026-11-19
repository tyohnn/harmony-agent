import { accountView, mergeAccount, readReviewAccount, readReviewDraft, ReviewAccount, type AppBundle, type AppVersion, type BundlePublication, type ReviewAccountView, type ReviewDraft } from "@os-playground/apps";
import { Option, Schema } from "effect";

import { openVault, sealJson } from "./app-auth/credentials";
import { removeApp } from "./app-events";
import { systemKernel, type KernelConfig } from "./config";
import { myPublisher } from "./connectors";
import { unseal } from "./vault";

/**
 * 제출 전 버전의 리뷰 초안과 초안(버전) 삭제하기(7c-3, ChatGPT 의 제출과 같게).
 *
 * ⚠ **초안에는 묶음(ZIP)이 비워 둔 릴리스 노트 · 데모 영상만 적는다.** 케이스 · 나라 · 번역은 묶음이 정하고, ZIP 에 적힌 릴리스 노트 · 영상은 제출할 때
 *    초안보다 이긴다(`reviewInfoOf`).
 * ⚠ **리뷰 계정은 봉인해 초안에 둔다**(문맥은 버전 번호, `KERNEL_VAULT_KEY`). 화면에는 비밀번호 없이 저장됐는지만 돌려주고, 비밀번호를 비워 저장하면
 *    앞서 봉인한 것을 둔다. 계정을 싣지 않은 저장은 봉인한 계정을 그대로 둔다. 낼 때 제출 번호에 묶어 다시 봉인한다(`app-submissions.ts`).
 * ⚠ 메일 방식은 심사용 메일(설정의 `reviewEmail`, `OS_REVIEW_EMAIL`)이 있을 때만 받는다.
 * ⚠ 봉인을 풀지 못한 계정(키가 바뀌었거나 없다)은 없는 계정과 가른다. 화면은 「다시 적어 주세요」로 알리고, 제출은 막는다.
 * ⚠ **삭제할 수 있는 버전은 그 앱의 맨 최신 버전이고 아직 내지 않은 것뿐이다.** 그 버전을 써 보기로 설치한 조직이 있으면 그 설치도 함께 걷는다
 *    (`listVersionInstallations`, 조직을 가리지 않는 읽기를 이 길만 쓴다. 2026-11-18 부터 (조직, 사람)마다다). 제출 · 게시된 버전은 심사 기록과 스토어가 가리켜 삭제하지 않는다.
 * ⚠ **버전을 먼저 삭제하고, 삭제했을 때만 설치를 걷는다.** 그사이 제출이 끼면 DB 가 삭제하기를 거절해 설치는 그대로 남는다. 남의 조직의 설치는 호출한 사람이
 *    아니라 그 조직의 시스템(`app-store`)으로 걷는다. 조직은 DB 의 설치 줄이 정한다.
 */
type Owned = { readonly ok: true; readonly version: AppVersion; readonly bundle: AppBundle } | { readonly ok: false };

/** 호출한 사람의 프로필이 그 버전의 묶음을 가졌는가. 아니면 없는 버전으로 답한다 */
const ownVersion = async (versionId: string, config: KernelConfig): Promise<Owned> =>
{
    const [publisher, version] = await Promise.all([myPublisher(config), config.store.getVersion(versionId)]);
    const bundle = version === undefined ? undefined : await config.store.getBundle(version.bundleId);

    return publisher === undefined || version === undefined || bundle === undefined || bundle.publisherId !== publisher.id ? { ok: false } : { ok: true, version, bundle };
};


const draftAccountContext = (versionId: string): string => `os-playground/review-draft/${versionId}/account`;

const decodeAccount = Schema.decodeUnknownOption(Schema.fromJsonString(ReviewAccount));

/** 초안의 리뷰 계정: 없음 · 봉인을 풀지 못함 · 푼 계정 */
export type DraftAccount = { readonly kind: "none" } | { readonly kind: "unreadable" } | { readonly kind: "ok"; readonly account: ReviewAccount };

/** 초안에 봉인해 둔 리뷰 계정을 푼다. 봉인한 글이 있는데 풀지 못하면 `unreadable` 이다 */
export const draftAccount = (versionId: string, draft: Pick<ReviewDraft, "sealedAccount"> | undefined, config: KernelConfig): DraftAccount =>
{
    if (draft?.sealedAccount === undefined)
    {
        return { kind: "none" };
    }

    const vault = openVault(config);
    const opened = vault.ok ? unseal(vault.keys, draft.sealedAccount, draftAccountContext(versionId)) : undefined;
    const decoded = opened === undefined ? Option.none() : decodeAccount(opened);

    return Option.isSome(decoded) ? { kind: "ok", account: decoded.value } : { kind: "unreadable" };
};

/** 화면에 내보낼 초안. 봉인한 계정은 빼고 비밀번호 없는 모양으로 싣고, 풀지 못했으면 그렇다고 적는다 */
export type DraftOut = Omit<ReviewDraft, "sealedAccount"> & { readonly account?: ReviewAccountView; readonly accountUnreadable?: true };

const draftOut = (draft: ReviewDraft, config: KernelConfig): DraftOut =>
{
    const { sealedAccount: _sealed, ...rest } = draft;
    const account = draftAccount(draft.versionId, draft, config);

    return { ...rest, ...(account.kind === "ok" ? { account: accountView(account.account) } : account.kind === "unreadable" ? { accountUnreadable: true } : {}) };
};

export interface DraftView
{
    /** 저장한 초안. 없으면 아직 적지 않았다 */
    readonly draft?: DraftOut;
    /** 심사용 메일. 없으면 메일 방식을 선택할 수 없다 */
    readonly reviewEmail?: string;
    /** 묶음이 정한 게시의 칸(나라 · 번역 · 릴리스 노트 · 데모 영상). 이 칸이 생기기 전에 올린 버전이면 비어 있다 */
    readonly publication: BundlePublication;
}

const EMPTY: BundlePublication = { countries: [], translations: {} };

/** 버전의 리뷰 초안과 묶음이 정한 칸. 남의 버전이면 `undefined` 다 */
export const reviewDraftView = async (versionId: string, config: KernelConfig): Promise<DraftView | undefined> =>
{
    const owned = await ownVersion(versionId, config);

    if (!owned.ok)
    {
        return undefined;
    }

    const draft = await config.store.getReviewDraft(versionId);

    return { ...(draft === undefined ? {} : { draft: draftOut(draft, config) }), ...(config.reviewEmail === undefined ? {} : { reviewEmail: config.reviewEmail }), publication: owned.version.read.publication ?? EMPTY };
};

export type DraftSave = { readonly ok: true; readonly draft: DraftOut } | { readonly ok: false; readonly status: 400 | 404 | 409; readonly reason: string };

/** 리뷰 초안을 저장한다. 남의 버전이면 404, 이미 제출한 버전이면 409 다 */
export const saveReviewDraft = async (versionId: string, input: unknown, config: KernelConfig, now: Date = new Date()): Promise<DraftSave> =>
{
    const owned = await ownVersion(versionId, config);

    if (!owned.ok)
    {
        return { ok: false, status: 404, reason: "버전을 찾지 못했어요." };
    }

    if ((await config.store.submissionOfVersion(versionId)) !== undefined)
    {
        return { ok: false, status: 409, reason: "이미 제출한 버전은 고칠 수 없어요. 새 버전으로 올려 주세요." };
    }

    const read = readReviewDraft(input);

    if (!read.ok)
    {
        return { ok: false, status: 400, reason: read.reason };
    }

    const previous = await config.store.getReviewDraft(versionId);
    const given = typeof input === "object" && input !== null && "account" in input ? input.account : undefined;
    let sealedAccount = previous?.sealedAccount;

    if (given !== undefined)
    {
        const account = readReviewAccount(given, config.reviewEmail);
        const vault = openVault(config);

        if (!account.ok)
        {
            return { ok: false, status: 400, reason: account.reason };
        }

        if (!vault.ok)
        {
            return { ok: false, status: 400, reason: "리뷰 계정을 저장하지 못했어요. 잠시 뒤 다시 저장해 주세요." };
        }

        const kept = draftAccount(versionId, previous, config);

        sealedAccount = sealJson(vault.key, mergeAccount(account.value, kept.kind === "ok" ? kept.account : undefined), draftAccountContext(versionId));
    }

    const draft = await config.store.saveReviewDraft({ versionId, ...read.value, ...(sealedAccount === undefined ? {} : { sealedAccount }), now: now.toISOString() });

    return draft === undefined ? { ok: false, status: 404, reason: "버전을 찾지 못했어요." } : { ok: true, draft: draftOut(draft, config) };
};

export type DraftDelete = { readonly ok: true; readonly uninstalled: number } | { readonly ok: false; readonly status: 404 | 409; readonly reason: string };

/** 최신 버전(아직 내지 않은 것)을 삭제한다. 그 버전의 써 보기 설치도 걷는다 */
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
        return { ok: false, status: 409, reason: "이미 제출한 버전은 삭제할 수 없어요." };
    }

    if (versions[0]?.id !== versionId)
    {
        return { ok: false, status: 409, reason: "최신 버전만 삭제할 수 있어요." };
    }

    if (!(await config.store.deleteVersion(versionId)))
    {
        return { ok: false, status: 409, reason: "이미 제출한 버전은 삭제할 수 없어요." };
    }

    const installed = await config.store.listVersionInstallations(versionId);

    for (const row of installed)
    {
        // ⚠ 앱은 사람마다 추가한다(2026-11-18). 써 보기로 추가한 그 사람의 줄을 그 사람을 실행 주체로 세워 뺀다
        await removeApp(row.appId, { ...systemKernel(row.tenantId, "app-store", config), runner: { kind: "person", userId: row.userId } });
    }

    return { ok: true, uninstalled: installed.length };
};
