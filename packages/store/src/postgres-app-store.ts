import type { AppBundle, AppListing, AppSubmission, AppVersion, BundleLogo, BundleRead, CheckResult, ReviewActor, ReviewDraft, ReviewEvent, ReviewEventKind, ReviewInfo, SubmissionStatus } from "@os-playground/apps";
import type { MarketplaceStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

/**
 * Postgres DB 의 앱 패키지 · 버전 · 제출 · 심사의 이벤트 · 스토어의 목록(7c-2 ~ 7c-4). `postgres-store.ts` 가 같은 풀을 넘겨 펼친다.
 *
 * ⚠ 전역 표라 tenant_id 로 좁히지 않는다. 누가 무엇을 할 수 있는지는 커널이 판정한다.
 * ⚠ 턴은 메모리 DB 와 같다. 같은 때면 번호를 바이트 차례(C)로 세운다.
 */
type Methods =
    | "saveBundle" | "getBundle" | "bundleByAppId" | "listBundles"
    | "addVersion" | "getVersion" | "listVersions" | "deleteVersion" | "getReviewDraft" | "saveReviewDraft" | "listVersionInstallations"
    | "saveSubmission" | "getSubmission" | "submissionOfVersion" | "listSubmissions" | "addReviewEvent" | "listReviewEvents"
    | "saveListing" | "getListing" | "listingBySlug" | "listingOfBundle" | "listListings" | "countListingInstalls";

interface BundleRow
{
    id: string;
    app_id: string;
    publisher_id: string;
    created_at: Date;
}

interface VersionRow
{
    id: string;
    bundle_id: string;
    hash: string;
    read: BundleRead;
    skill_files: Readonly<Record<string, string>>;
    content_files: Readonly<Record<string, string>> | null;
    connector_id: string | null;
    logo: BundleLogo | null;
    created_at: Date;
}

interface SubmissionRow
{
    id: string;
    bundle_id: string;
    version_id: string;
    publisher_id: string;
    status: SubmissionStatus;
    review: ReviewInfo;
    sealed_account: string | null;
    checks: ReadonlyArray<CheckResult>;
    needs_reviewer: boolean;
    created_at: Date;
    updated_at: Date;
}

interface EventRow
{
    submission_id: string;
    at: Date;
    actor: ReviewActor;
    kind: ReviewEventKind;
    note: string | null;
}

interface ListingRow
{
    id: string;
    bundle_id: string;
    slug: string;
    publisher_id: string;
    version_id: string;
    approved_tools: ReadonlyArray<string> | null;
    published_at: Date;
    updated_at: Date;
}

const toBundle = (row: BundleRow): AppBundle => ({ id: row.id, appId: row.app_id, publisherId: row.publisher_id, createdAt: iso(row.created_at) });

const toVersion = (row: VersionRow): AppVersion => ({
    id: row.id,
    bundleId: row.bundle_id,
    hash: row.hash,
    read: row.read,
    skillFiles: row.skill_files,
    ...(row.content_files === null ? {} : { contentFiles: row.content_files }),
    ...(row.connector_id === null ? {} : { connectorId: row.connector_id }),
    ...(row.logo === null ? {} : { logo: row.logo }),
    createdAt: iso(row.created_at),
});

const toSubmission = (row: SubmissionRow): AppSubmission => ({
    id: row.id,
    bundleId: row.bundle_id,
    versionId: row.version_id,
    publisherId: row.publisher_id,
    status: row.status,
    review: row.review,
    ...(row.sealed_account === null ? {} : { sealedAccount: row.sealed_account }),
    checks: row.checks,
    needsReviewer: row.needs_reviewer,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
});

interface DraftRow
{
    version_id: string;
    video_url: string | null;
    release_notes: string | null;
    sealed_account: string | null;
    updated_at: Date;
}

const toDraft = (row: DraftRow): ReviewDraft => ({
    versionId: row.version_id,
    ...(row.video_url === null ? {} : { videoUrl: row.video_url }),
    ...(row.release_notes === null ? {} : { releaseNotes: row.release_notes }),
    ...(row.sealed_account === null ? {} : { sealedAccount: row.sealed_account }),
    updatedAt: iso(row.updated_at),
});

const toEvent = (row: EventRow): ReviewEvent => ({ submissionId: row.submission_id, at: iso(row.at), actor: row.actor, kind: row.kind, ...(row.note === null ? {} : { note: row.note }) });

const toListing = (row: ListingRow): AppListing => ({
    id: row.id,
    bundleId: row.bundle_id,
    slug: row.slug,
    publisherId: row.publisher_id,
    versionId: row.version_id,
    ...(row.approved_tools === null ? {} : { approvedTools: row.approved_tools }),
    publishedAt: iso(row.published_at),
    updatedAt: iso(row.updated_at),
});

const constraintOf = (error: unknown): string | undefined =>
    typeof error === "object" && error !== null && "code" in error && error.code === "23505" && "constraint" in error && typeof error.constraint === "string" ? error.constraint : undefined;

const missingParent = (error: unknown): boolean => typeof error === "object" && error !== null && "code" in error && error.code === "23503";

export const postgresAppStore = ({ rows }: Database): Pick<MarketplaceStore, Methods> => ({
    saveBundle: async (bundle) =>
    {
        try
        {
            const [row] = await rows<BundleRow>(
                `insert into os.app_bundle (id, app_id, publisher_id, created_at) values ($1, $2, $3, $4)
                 on conflict (id) do update set id = excluded.id
                 returning *`,
                [bundle.id, bundle.appId, bundle.publisherId, bundle.now],
            );

            if (row === undefined)
            {
                throw new Error("앱 패키지를 적지 못했어요.");
            }

            return { ok: true, bundle: toBundle(row) };
        }
        catch (error)
        {
            if (constraintOf(error) === "app_bundle_app_id_key")
            {
                return { ok: false, reason: "app-id-taken" };
            }

            throw error;
        }
    },
    getBundle: async (id) =>
    {
        const [row] = await rows<BundleRow>("select * from os.app_bundle where id = $1", [id]);

        return row === undefined ? undefined : toBundle(row);
    },
    bundleByAppId: async (appId) =>
    {
        const [row] = await rows<BundleRow>("select * from os.app_bundle where app_id = $1", [appId]);

        return row === undefined ? undefined : toBundle(row);
    },
    listBundles: async (publisherId) => (await rows<BundleRow>("select * from os.app_bundle where publisher_id = $1 order by app_id collate \"C\"", [publisherId])).map(toBundle),

    addVersion: async (version) =>
    {
        try
        {
            const inserted = await rows<VersionRow>(
                `insert into os.app_version (id, bundle_id, hash, read, skill_files, content_files, connector_id, logo, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 on conflict (bundle_id, hash) do nothing
                 returning *`,
                [version.id, version.bundleId, version.hash, JSON.stringify(version.read), JSON.stringify(version.skillFiles), version.contentFiles === undefined ? null : JSON.stringify(version.contentFiles), version.connectorId ?? null, version.logo === undefined ? null : JSON.stringify(version.logo), version.now],
            );
            const [row] = inserted;

            if (row !== undefined)
            {
                return { version: toVersion(row), created: true };
            }

            const [same] = await rows<VersionRow>("select * from os.app_version where bundle_id = $1 and hash = $2", [version.bundleId, version.hash]);

            return same === undefined ? undefined : { version: toVersion(same), created: false };
        }
        catch (error)
        {
            if (missingParent(error))
            {
                return undefined;
            }

            throw error;
        }
    },
    getVersion: async (id) =>
    {
        const [row] = await rows<VersionRow>("select * from os.app_version where id = $1", [id]);

        return row === undefined ? undefined : toVersion(row);
    },
    listVersions: async (bundleId) =>
        (await rows<VersionRow>("select * from os.app_version where bundle_id = $1 order by created_at desc, id::text collate \"C\"", [bundleId])).map(toVersion),
    deleteVersion: async (id) =>
        (await rows<{ id: string }>(
            `delete from os.app_version v where v.id = $1
               and not exists (select 1 from os.app_submission s where s.version_id = v.id)
               and not exists (select 1 from os.app_listing l where l.version_id = v.id)
             returning v.id`,
            [id],
        )).length > 0,
    getReviewDraft: async (versionId) =>
    {
        const [row] = await rows<DraftRow>("select * from os.app_review_draft where version_id = $1", [versionId]);

        return row === undefined ? undefined : toDraft(row);
    },
    saveReviewDraft: async (draft) =>
    {
        try
        {
            const [row] = await rows<DraftRow>(
                `insert into os.app_review_draft (version_id, video_url, release_notes, sealed_account, updated_at) values ($1, $2, $3, $4, $5)
                 on conflict (version_id) do update set video_url = excluded.video_url, release_notes = excluded.release_notes, sealed_account = excluded.sealed_account, updated_at = excluded.updated_at
                 returning *`,
                [draft.versionId, draft.videoUrl ?? null, draft.releaseNotes ?? null, draft.sealedAccount ?? null, draft.now],
            );

            return row === undefined ? undefined : toDraft(row);
        }
        catch (error)
        {
            if (missingParent(error))
            {
                return undefined;
            }

            throw error;
        }
    },
    listVersionInstallations: async (versionId) =>
        (await rows<{ tenant_id: string; user_id: string; app_id: string }>(
            "select tenant_id, user_id, app_id from os.person_app where source ->> 'kind' = 'version' and source ->> 'versionId' = $1",
            [versionId],
        )).map((row) => ({ tenantId: row.tenant_id, userId: row.user_id, appId: row.app_id })),

    saveSubmission: async (submission) =>
    {
        const [row] = await rows<SubmissionRow>(
            `insert into os.app_submission (id, bundle_id, version_id, publisher_id, status, review, sealed_account, checks, needs_reviewer, created_at, updated_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
             on conflict (id) do update set status = excluded.status, review = excluded.review, sealed_account = excluded.sealed_account,
                 checks = excluded.checks, needs_reviewer = excluded.needs_reviewer, updated_at = excluded.updated_at
             returning *`,
            [
                submission.id,
                submission.bundleId,
                submission.versionId,
                submission.publisherId,
                submission.status,
                JSON.stringify(submission.review),
                submission.sealedAccount ?? null,
                JSON.stringify(submission.checks),
                submission.needsReviewer,
                submission.now,
            ],
        );

        if (row === undefined)
        {
            throw new Error("제출을 적지 못했어요.");
        }

        return toSubmission(row);
    },
    getSubmission: async (id) =>
    {
        const [row] = await rows<SubmissionRow>("select * from os.app_submission where id = $1", [id]);

        return row === undefined ? undefined : toSubmission(row);
    },
    submissionOfVersion: async (versionId) =>
    {
        const [row] = await rows<SubmissionRow>("select * from os.app_submission where version_id = $1", [versionId]);

        return row === undefined ? undefined : toSubmission(row);
    },
    listSubmissions: async (filter = {}) =>
        (await rows<SubmissionRow>(
            `select * from os.app_submission
             where ($1::uuid is null or bundle_id = $1) and ($2::text[] is null or status = any($2))
             order by created_at desc, id::text collate "C"`,
            [filter.bundleId ?? null, filter.statuses === undefined ? null : [...filter.statuses]],
        )).map(toSubmission),
    addReviewEvent: async (event) =>
    {
        const [row] = await rows<EventRow>(
            "insert into os.app_review_event (submission_id, at, actor, kind, note) values ($1, $2, $3, $4, $5) returning submission_id, at, actor, kind, note",
            [event.submissionId, event.at, JSON.stringify(event.actor), event.kind, event.note ?? null],
        );

        if (row === undefined)
        {
            throw new Error("심사의 이벤트를 적지 못했어요.");
        }

        return toEvent(row);
    },
    listReviewEvents: async (submissionId) =>
        (await rows<EventRow>("select submission_id, at, actor, kind, note from os.app_review_event where submission_id = $1 order by seq", [submissionId])).map(toEvent),

    saveListing: async (listing) =>
    {
        const [row] = await rows<ListingRow>(
            `insert into os.app_listing (id, bundle_id, slug, publisher_id, version_id, approved_tools, published_at, updated_at) values ($1, $2, $3, $4, $5, $6, $7, $7)
             on conflict (bundle_id) do update set slug = excluded.slug, publisher_id = excluded.publisher_id, version_id = excluded.version_id,
                 approved_tools = excluded.approved_tools, updated_at = excluded.updated_at
             returning *`,
            [listing.id, listing.bundleId, listing.slug, listing.publisherId, listing.versionId, listing.approvedTools === undefined ? null : JSON.stringify(listing.approvedTools), listing.now],
        );

        if (row === undefined)
        {
            throw new Error("스토어의 목록을 적지 못했어요.");
        }

        return toListing(row);
    },
    getListing: async (id) =>
    {
        const [row] = await rows<ListingRow>("select * from os.app_listing where id = $1", [id]);

        return row === undefined ? undefined : toListing(row);
    },
    listingBySlug: async (slug) =>
    {
        const [row] = await rows<ListingRow>("select * from os.app_listing where slug = $1", [slug]);

        return row === undefined ? undefined : toListing(row);
    },
    listingOfBundle: async (bundleId) =>
    {
        const [row] = await rows<ListingRow>("select * from os.app_listing where bundle_id = $1", [bundleId]);

        return row === undefined ? undefined : toListing(row);
    },
    listListings: async () => (await rows<ListingRow>("select * from os.app_listing order by published_at, id::text collate \"C\"")).map(toListing),
    countListingInstalls: async (listingId) =>
    {
        const [row] = await rows<{ count: string }>("select count(*) as count from os.person_app where source ->> 'kind' = 'listing' and source ->> 'listingId' = $1", [listingId]);

        return Number(row?.count ?? "0");
    },
});
