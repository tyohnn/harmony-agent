import {
    accountMissing,
    accountText,
    approveTools,
    checksPass,
    firstReview,
    isReviewerOf,
    move,
    needsReviewer,
    reviewInfoOf,
    reviewerList,
    submissionChecks,
    type AppSubmission,
    type AppVersion,
    type CheckResult,
    type ReviewActor,
    type ReviewEvent,
} from "@os-playground/apps";
import { Option, Schema } from "effect";

import { openVault, sealJson } from "./app-auth/credentials";
import { draftAccount } from "./app-drafts";
import { myPublisher, rescanConnector } from "./connectors";
import { personOf, type KernelConfig } from "./config";
import { unseal } from "./vault";

/**
 * 제출과 심사(7c-3). 개발자가 버전 하나를 리뷰 정보와 함께 내면 검사를 짓고(`submissionChecks`), 사람이 볼 버전이면 심사자가 승인 · 거절한다.
 * 게시는 `app-listings.ts` 가 한다.
 *
 * ⚠ **검사를 모두 지나야 제출한다.** 도메인 소유 확인은 ChatGPT 와 같이 제출의 조건이다(운영 카탈로그의 커넥터는 예외). 커넥터가 버전에 이어져 있지
 *    않으면 패키지의 서버 주소로 다시 찾는다(올린 뒤에 등록했을 수 있다). 제출할 때 커넥터를 한 번 더 스캔한다.
 * ⚠ **심사자는 플랫폼의 역할이다.** 조직의 소유자 · 구성원과 다른 층이라 `OS_REVIEWERS`(사람 번호를 쉼표로)로 정한다. 비어 있으면 개발에서만
 *    조직의 소유자를 심사자로 본다(프로덕션에서는 아무도 아니다).
 * ⚠ **1차 검토는 에이전트의 몫이다.** v0 은 규칙으로 지은 검토(`firstReview`)를 제출과 함께 이벤트로 남긴다. 사람의 결정 앞에 보인다.
 * ⚠ 리뷰 계정은 금고의 키로 봉인하고(제출 번호에 패키지) 심사자에게만 풀어 준다. 개발자의 화면에도 다시 보이지 않는다.
 */
const accountContext = (submissionId: string): string => `os-playground/submission/${submissionId}/account`;

const decodeAccount = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ account: Schema.String })));

/** 호출한 사람이 심사자인가 */
export const isReviewer = (config: KernelConfig, env: NodeJS.ProcessEnv = process.env): boolean =>
    isReviewerOf(config.principal.kind === "person" ? { userId: config.principal.userId, role: config.principal.role } : undefined, reviewerList(env.OS_REVIEWERS), env.NODE_ENV === "production");

const reviewerOf = (config: KernelConfig): ReviewActor | undefined =>
{
    const person = personOf(config);

    return person === undefined || !isReviewer(config) ? undefined : { kind: "reviewer", userId: person.userId };
};

/** 버전의 커넥터. 버전에 잇지 않았으면 패키지의 서버 주소로 찾는다 */
const connectorOf = async (version: AppVersion, config: KernelConfig) =>
    (version.connectorId === undefined ? undefined : await config.store.getConnector(version.connectorId)) ?? (await config.store.connectorByUrl(version.read.server.url));

/** 제출하기 전의 검사. 커넥터를 한 번 스캔한다 */
export const versionChecks = async (version: AppVersion, config: KernelConfig, now: Date = new Date()): Promise<ReadonlyArray<CheckResult>> =>
{
    const connector = await connectorOf(version, config);
    const scan = connector === undefined ? undefined : await rescanConnector(connector.id, config, now);
    const latest = connector === undefined ? undefined : await config.store.getConnector(connector.id);

    // 서버가 닿지 않아 `broken` 이면 도메인은 탓하지 않는다(닿지 않음은 스캔의 검사가 따로 든다)
    return submissionChecks({
        read: version.read,
        skillFiles: version.skillFiles,
        ...(latest === undefined ? {} : { connector: { verified: latest.status === "verified" || (latest.status === "broken" && latest.verifiedAt !== undefined), platform: latest.owner.kind === "platform" } }),
        ...(scan === undefined ? {} : { scan }),
    });
};

export type SubmitResult =
    | { readonly ok: true; readonly submission: AppSubmission }
    | { readonly ok: false; readonly status: 400 | 403 | 404 | 409 | 422; readonly reason: string; readonly checks?: ReadonlyArray<CheckResult> };

/**
 * 버전 하나를 낸다. 리뷰 정보는 버전(ZIP)의 케이스와 리뷰 초안(ZIP 이 비운 릴리스 노트 · 데모 영상)으로 짓고(`reviewInfoOf`), 리뷰 계정(선택)만 받는다.
 * 사람이 볼 버전이 아니면 곧바로 승인된다.
 */
export const submitVersion = async (versionId: string, input: { readonly account?: string }, config: KernelConfig, now: Date = new Date()): Promise<SubmitResult> =>
{
    const person = personOf(config);
    const [publisher, version] = await Promise.all([myPublisher(config), config.store.getVersion(versionId)]);
    const bundle = version === undefined ? undefined : await config.store.getBundle(version.bundleId);

    if (person === undefined || publisher === undefined || version === undefined || bundle === undefined || bundle.publisherId !== publisher.id)
    {
        return { ok: false, status: 404, reason: "버전을 찾지 못했어요." };
    }

    if ((await config.store.submissionOfVersion(versionId)) !== undefined)
    {
        return { ok: false, status: 409, reason: "이미 제출한 버전이에요. 고쳤으면 새 버전을 올려 주세요." };
    }

    const draft = await config.store.getReviewDraft(versionId);
    const review = reviewInfoOf(version.read, draft);

    if (!review.ok)
    {
        return { ok: false, status: 400, reason: review.reason };
    }

    // 리뷰 계정은 초안에 봉인한 것이 먼저다. 초안에 없을 때만 옛 문자열 한 줄(`input.account`)을 받는다
    const saved = draftAccount(versionId, draft, config);
    const legacy = (input.account ?? "").trim();
    const structured = saved.kind === "ok" ? saved.account : undefined;

    if (saved.kind === "unreadable")
    {
        return { ok: false, status: 400, reason: "저장한 리뷰 계정을 읽지 못했어요. 리뷰 계정을 다시 적어 주세요." };
    }

    const missing = structured === undefined && legacy !== "" ? undefined : accountMissing(structured);

    if (missing !== undefined)
    {
        return { ok: false, status: 400, reason: missing };
    }

    const checks = await versionChecks(version, config, now);

    if (!checksPass(checks))
    {
        return { ok: false, status: 422, reason: "검사에 걸린 것이 있어요.", checks };
    }

    const listing = await config.store.listingOfBundle(bundle.id);
    const published = listing === undefined ? undefined : await config.store.getVersion(listing.versionId);
    const human = needsReviewer(version.read, published?.read);
    const id = crypto.randomUUID();
    const vault = openVault(config);
    const account = structured === undefined ? legacy : accountText(structured, config.reviewEmail);
    const sealedAccount = account === "" || !vault.ok ? undefined : sealJson(vault.key, { account }, accountContext(id));
    const submission = await config.store.saveSubmission({
        id,
        bundleId: bundle.id,
        versionId,
        publisherId: publisher.id,
        status: human ? "submitted" : "approved",
        review: review.value,
        ...(sealedAccount === undefined ? {} : { sealedAccount }),
        checks,
        needsReviewer: human,
        now: now.toISOString(),
    });
    // 제출 번호로 다시 봉인했으니 초안의 봉인한 계정은 비운다. 같은 비밀번호가 두 곳에 남지 않게 한다
    if (draft?.sealedAccount !== undefined)
    {
        const { sealedAccount: _cleared, updatedAt: _at, ...kept } = draft;

        await config.store.saveReviewDraft({ ...kept, now: now.toISOString() });
    }

    const scan = version.connectorId === undefined ? undefined : await config.store.latestConnectorScan(version.connectorId);

    await config.store.addReviewEvent({ submissionId: id, at: now.toISOString(), actor: { kind: "publisher", userId: person.userId }, kind: "submitted", note: review.value.releaseNotes });
    await config.store.addReviewEvent({
        submissionId: id,
        at: now.toISOString(),
        actor: { kind: "agent" },
        kind: "agent-note",
        note: firstReview({ read: version.read, checks, ...(published === undefined ? {} : { published: published.read }), toolCount: scan?.tools.length ?? 0 }),
    });

    if (!human)
    {
        await config.store.addReviewEvent({ submissionId: id, at: now.toISOString(), actor: { kind: "system" }, kind: "approved", note: "권한과 서버 주소가 그대로라 검사만으로 승인했어요." });
    }

    return { ok: true, submission };
};

export type DecideResult = { readonly ok: true; readonly submission: AppSubmission } | { readonly ok: false; readonly status: 403 | 404 | 409; readonly reason: string };

const decide = async (submissionId: string, action: "withdraw" | "start-review" | "approve" | "reject", note: string | undefined, config: KernelConfig, now: Date): Promise<DecideResult> =>
{
    const submission = await config.store.getSubmission(submissionId);
    const person = personOf(config);

    if (submission === undefined || person === undefined)
    {
        return { ok: false, status: 404, reason: "제출을 찾지 못했어요." };
    }

    const publisher = await myPublisher(config);
    const actor: ReviewActor | undefined = action === "withdraw"
        ? (publisher?.id === submission.publisherId ? { kind: "publisher", userId: person.userId } : undefined)
        : reviewerOf(config);

    if (actor === undefined)
    {
        return { ok: false, status: action === "withdraw" ? 404 : 403, reason: action === "withdraw" ? "제출을 찾지 못했어요." : "심사자만 할 수 있어요." };
    }

    const moved = move(submission.status, action, actor, note);

    if (!moved.ok)
    {
        return { ok: false, status: 409, reason: moved.reason };
    }

    const { createdAt: _created, updatedAt: _updated, ...fields } = submission;
    const saved = await config.store.saveSubmission({ ...fields, status: moved.status, now: now.toISOString() });
    const kind: ReviewEvent["kind"] = action === "withdraw" ? "withdrawn" : action === "start-review" ? "review-started" : action === "approve" ? "approved" : "rejected";
    const trimmed = note?.trim() ?? "";

    await config.store.addReviewEvent({ submissionId, at: now.toISOString(), actor, kind, ...(trimmed === "" ? {} : { note: trimmed }) });

    return { ok: true, submission: saved };
};

/** 개발자가 심사 중인 제출을 거둔다 */
export const withdrawSubmission = async (submissionId: string, config: KernelConfig, now: Date = new Date()): Promise<DecideResult> => decide(submissionId, "withdraw", undefined, config, now);

/** 심사자가 심사를 시작한다 */
export const startReview = async (submissionId: string, config: KernelConfig, now: Date = new Date()): Promise<DecideResult> => decide(submissionId, "start-review", undefined, config, now);

/** 심사자가 승인한다 */
export const approveSubmission = async (submissionId: string, note: string | undefined, config: KernelConfig, now: Date = new Date()): Promise<DecideResult> => decide(submissionId, "approve", note, config, now);

/** 심사자가 이유와 함께 거절한다 */
export const rejectSubmission = async (submissionId: string, note: string, config: KernelConfig, now: Date = new Date()): Promise<DecideResult> => decide(submissionId, "reject", note, config, now);

/** 심사 화면의 제출 하나. 리뷰 계정은 심사자에게만 풀어 준다 */
export interface SubmissionView
{
    readonly submission: Omit<AppSubmission, "sealedAccount">;
    readonly version: Omit<AppVersion, "skillFiles">;
    readonly skillFiles: Readonly<Record<string, string>>;
    readonly events: ReadonlyArray<ReviewEvent>;
    readonly account?: string;
    readonly hasAccount: boolean;
    readonly publisherName?: string;
}

const viewOf = async (submission: AppSubmission, reviewer: boolean, config: KernelConfig): Promise<SubmissionView | undefined> =>
{
    const [version, events, publisher] = await Promise.all([config.store.getVersion(submission.versionId), config.store.listReviewEvents(submission.id), config.store.getPublisher(submission.publisherId)]);

    if (version === undefined)
    {
        return undefined;
    }

    const vault = openVault(config);
    const opened = reviewer && vault.ok && submission.sealedAccount !== undefined ? unseal(vault.keys, submission.sealedAccount, accountContext(submission.id)) : undefined;
    const decoded = opened === undefined ? Option.none() : decodeAccount(opened);
    const account = Option.isSome(decoded) ? decoded.value.account : undefined;
    const { sealedAccount: _sealed, ...visible } = submission;
    const { skillFiles, ...meta } = version;

    return {
        submission: visible,
        version: meta,
        skillFiles,
        events,
        ...(account === undefined ? {} : { account }),
        hasAccount: submission.sealedAccount !== undefined,
        ...(publisher === undefined ? {} : { publisherName: publisher.displayName }),
    };
};

/** 심사 대기열. 심사자만 본다. 사람이 볼 버전 가운데 낸 것 · 심사 중인 것이고, 오래된 것이 앞이다 */
export const reviewQueue = async (config: KernelConfig): Promise<ReadonlyArray<SubmissionView> | undefined> =>
{
    if (!isReviewer(config))
    {
        return undefined;
    }

    const waiting = (await config.store.listSubmissions({ statuses: ["submitted", "in_review"] })).filter((row) => row.needsReviewer).reverse();
    const views = await Promise.all(waiting.map((row) => viewOf(row, true, config)));

    return views.filter((view): view is SubmissionView => view !== undefined);
};

/** 제출 하나. 심사자와 그 버전을 낸 개발자만 보고, 리뷰 계정은 심사자에게만 풀어 준다 */
export const submissionView = async (submissionId: string, config: KernelConfig): Promise<SubmissionView | undefined> =>
{
    const submission = await config.store.getSubmission(submissionId);

    if (submission === undefined)
    {
        return undefined;
    }

    const reviewer = isReviewer(config);
    const publisher = await myPublisher(config);

    if (!reviewer && publisher?.id !== submission.publisherId)
    {
        return undefined;
    }

    return viewOf(submission, reviewer, config);
};

/** 게시할 때 보일 도구. 마지막 스캔에서 검사를 지난 도구다 */
export const toolsToApprove = async (version: AppVersion, config: KernelConfig): Promise<ReadonlyArray<string> | undefined> =>
{
    const connector = await connectorOf(version, config);
    const scan = connector === undefined ? undefined : await config.store.latestConnectorScan(connector.id);

    if (scan === undefined || !scan.listed)
    {
        return undefined;
    }

    const flagged = new Set(scan.issues.flatMap((issue) => ("tool" in issue ? [issue.tool] : [])));

    return approveTools([], scan.tools, flagged).approved;
};
