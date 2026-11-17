import { Option, Schema } from "effect";

import type { BundleRead } from "./bundle";
import type { ConnectorScan } from "./connector";

/**
 * 제출 · 심사 · 게시(7c-3 · 7c-4). 버전 하나에 제출 하나이고, 제출은 상태 기계를 지난다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ **검사를 모두 지나야 제출한다.** 검사는 커널이 버전 · 커넥터 · 마지막 스캔으로 짓고(`submissionChecks`), 하나라도 걸리면 제출하지 못한다.
 *    도메인 소유 확인은 ChatGPT 와 같이 제출의 조건이다.
 * ⚠ **사람이 볼 버전은 첫 버전 · 권한이 는 버전 · 서버 주소가 바뀐 버전이다**(`needsReviewer`). 그 밖의 버전은 검사만 지나면 곧바로 승인되고 개발자가 게시한다.
 * ⚠ **심사의 1차 검토는 에이전트의 몫이다.** v0 은 규칙으로 짓는 검토(`firstReview`)이고, 심사 화면이 사람의 결정 앞에 보인다. 모델이 읽는 검토는 뒤에 붙인다.
 * ⚠ 심사의 이벤트는 덧붙이기만 한다(`ReviewEvent`). 거절은 이유와 함께이고, 다시 내려면 새 버전으로 낸다.
 */
export type SubmissionStatus = "submitted" | "in_review" | "approved" | "rejected" | "published" | "withdrawn";

export const TestCase = Schema.Struct({
    /** 케이스의 이름(시나리오). 패키지가 정한 케이스에 있고 옛 제출에는 없다 */
    description: Schema.optionalKey(Schema.String),
    /** 사람이 말한 것 */
    prompt: Schema.String,
    /** 호출될 도구(없으면 호출하지 않아야 한다) */
    tool: Schema.optionalKey(Schema.String),
    /** 보여야 할 것. 실패 케이스는 비어 있을 수 있다(앱이 호출되지 않는 것이 기대다) */
    expected: Schema.String,
});

export type TestCase = typeof TestCase.Type;

export const ReviewInfo = Schema.Struct({
    positive: Schema.Array(TestCase),
    negative: Schema.Array(TestCase),
    videoUrl: Schema.optionalKey(Schema.String),
    releaseNotes: Schema.String,
});

export type ReviewInfo = typeof ReviewInfo.Type;

/** ChatGPT 의 제출과 같은 수다 */
export const POSITIVE_CASES = 5;

export const NEGATIVE_CASES = 3;

export type CheckName = "connector" | "domain" | "reachable" | "annotations" | "privacy" | "support" | "skills";

export interface CheckResult
{
    readonly name: CheckName;
    readonly ok: boolean;
    readonly detail?: string;
    /** 스킬 검사가 걸린 파일들(패키지 안의 경로). 화면이 스킬마다의 상태를 이 칸으로 읽는다 */
    readonly paths?: ReadonlyArray<string>;
}

export interface AppSubmission
{
    readonly id: string;
    readonly bundleId: string;
    readonly versionId: string;
    readonly publisherId: string;
    readonly status: SubmissionStatus;
    readonly review: ReviewInfo;
    /** 리뷰 계정(아이디 · 비밀번호 · 순서). 커널이 봉인한 텍스트이고 심사자의 화면에서만 푼다 */
    readonly sealedAccount?: string;
    readonly checks: ReadonlyArray<CheckResult>;
    /** 사람이 봐야 하는 버전인가. 아니면 제출과 함께 승인된다 */
    readonly needsReviewer: boolean;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export type NewAppSubmission = Omit<AppSubmission, "createdAt" | "updatedAt"> & { readonly now: string };

export type ReviewActor = { readonly kind: "publisher" | "reviewer"; readonly userId: string } | { readonly kind: "agent" | "system" };

export type ReviewEventKind = "submitted" | "withdrawn" | "review-started" | "approved" | "rejected" | "published" | "agent-note";

export interface ReviewEvent
{
    readonly submissionId: string;
    readonly at: string;
    readonly actor: ReviewActor;
    readonly kind: ReviewEventKind;
    readonly note?: string;
}

/** 스토어에 보이는 한 줄(7c-4). 패키지 하나에 하나이고 게시한 버전이 바뀌어도 슬러그는 그대로다 */
export interface AppListing
{
    readonly id: string;
    readonly bundleId: string;
    /** 앱 번호와 같다. 스토어 주소와 딥링크가 쓴다 */
    readonly slug: string;
    readonly publisherId: string;
    readonly versionId: string;
    /**
     * 검사를 지나 모델과 화면에 보이는 도구의 이름. 게시할 때의 스캔에서 정하고, 하루 한 번 다시 스캔해 검사를 지난 새 도구만 더한다(ChatGPT 의
     * 일일 스캔과 같다). 없으면 거르지 않는다
     */
    readonly approvedTools?: ReadonlyArray<string>;
    readonly publishedAt: string;
    readonly updatedAt: string;
}

export type NewAppListing = Omit<AppListing, "updatedAt" | "publishedAt"> & { readonly now: string };

/**
 * 다시 스캔한 도구로 보일 도구를 고친다. 검사(제목 · 세 힌트)를 지난 새 도구는 더하고, 걸린 새 도구는 보류하며, 서버에서 빠진 도구는 뺀다.
 * 이미 보이던 도구는 이번에 걸려도 그대로 둔다(게시한 버전의 약속을 깨지 않는다).
 */
export const approveTools = (approved: ReadonlyArray<string>, scanned: ReadonlyArray<{ readonly name: string }>, flagged: ReadonlySet<string>): { readonly approved: ReadonlyArray<string>; readonly held: ReadonlyArray<string> } =>
{
    const present = new Set(scanned.map((tool) => tool.name));
    const kept = approved.filter((name) => present.has(name));
    const fresh = scanned.map((tool) => tool.name).filter((name) => !approved.includes(name));

    return { approved: [...kept, ...fresh.filter((name) => !flagged.has(name))], held: fresh.filter((name) => flagged.has(name)) };
};

export type ReviewRead = { readonly ok: true; readonly value: ReviewInfo } | { readonly ok: false; readonly reason: string };

/** 제출 전 버전에 저장해 둔 리뷰 초안. 패키지(ZIP)가 비워 둔 릴리스 노트 · 데모 영상만 여기서 채운다 */
export interface ReviewDraft
{
    readonly versionId: string;
    readonly videoUrl?: string;
    readonly releaseNotes?: string;
    /** 리뷰 계정(`review-account.ts`). 커널이 봉인한 텍스트이고 DB 는 풀지 않는다 */
    readonly sealedAccount?: string;
    readonly updatedAt: string;
}

export type NewReviewDraft = Omit<ReviewDraft, "updatedAt"> & { readonly now: string };

export const RELEASE_NOTES_LIMIT = 4000;

const DraftInput = Schema.Struct({ videoUrl: Schema.optionalKey(Schema.String), releaseNotes: Schema.optionalKey(Schema.String) });

export type DraftRead = { readonly ok: true; readonly value: { readonly videoUrl?: string; readonly releaseNotes?: string } } | { readonly ok: false; readonly reason: string };

/** 화면이 보낸 초안을 읽는다. 비운 칸은 담지 않고, 영상은 비우거나 https 다 */
export const readReviewDraft = (input: unknown): DraftRead =>
{
    const decoded = Schema.decodeUnknownOption(DraftInput)(input);

    if (Option.isNone(decoded))
    {
        return { ok: false, reason: "리뷰 정보를 읽지 못했어요. 다시 저장해 주세요." };
    }

    const videoUrl = decoded.value.videoUrl?.trim() ?? "";
    const releaseNotes = decoded.value.releaseNotes?.trim() ?? "";

    if (videoUrl !== "" && !videoUrl.startsWith("https://"))
    {
        return { ok: false, reason: "영상 주소는 https 로 시작해야 해요." };
    }

    if (releaseNotes.length > RELEASE_NOTES_LIMIT)
    {
        return { ok: false, reason: `릴리스 노트는 ${RELEASE_NOTES_LIMIT}자까지예요.` };
    }

    return { ok: true, value: { ...(videoUrl === "" ? {} : { videoUrl }), ...(releaseNotes === "" ? {} : { releaseNotes }) } };
};

const blank = (value: string | undefined): boolean => value === undefined || value.trim() === "";

/** 케이스 하나에 빠진 칸. 성공은 말 · 호출될 도구 · 기대 결과, 실패는 시나리오 · 말이다(ChatGPT 의 제출과 같다) */
const missingField = (entry: TestCase, kind: "positive" | "negative"): string | undefined =>
{
    if (kind === "negative")
    {
        return blank(entry.description) ? "시나리오" : blank(entry.prompt) ? "프롬프트" : undefined;
    }

    return blank(entry.prompt) ? "프롬프트" : blank(entry.tool) ? "호출될 도구" : blank(entry.expected) ? "기대 결과" : undefined;
};

/**
 * 제출할 리뷰 정보를 버전과 초안으로 짓는다. 케이스는 버전(ZIP)의 것이다. 릴리스 노트와 데모 영상은 ZIP 에 적혀 있으면 그 값이 이기고(ChatGPT 와 같다),
 * 없으면 초안의 값이다. 성공 5 · 실패 3 이 아니거나 빈 칸이 있으면, 또는 릴리스 노트나 https 데모 영상이 없으면 제출하지 못한다.
 */
export const reviewInfoOf = (read: Pick<BundleRead, "review" | "publication">, draft: Pick<ReviewDraft, "videoUrl" | "releaseNotes"> | undefined): ReviewRead =>
{
    const positive = read.review?.positive ?? [];
    const negative = read.review?.negative ?? [];

    if (positive.length !== POSITIVE_CASES || negative.length !== NEGATIVE_CASES)
    {
        return { ok: false, reason: `패키지 ZIP에 성공 케이스 ${POSITIVE_CASES}개와 실패 케이스 ${NEGATIVE_CASES}개를 적어 주세요(지금 ${positive.length}개 · ${negative.length}개).` };
    }

    for (const [kind, cases, label] of [["positive", positive, "성공 케이스"], ["negative", negative, "실패 케이스"]] as const)
    {
        for (const [index, entry] of cases.entries())
        {
            const missing = missingField(entry, kind);

            if (missing !== undefined)
            {
                return { ok: false, reason: `${label} ${index + 1}의 ${missing} 칸이 비어 있어요. 패키지 ZIP을 고쳐 다시 업로드해 주세요.` };
            }
        }
    }

    const releaseNotes = read.publication?.releaseNotes ?? draft?.releaseNotes ?? "";
    const videoUrl = read.publication?.demoRecordingUrl ?? draft?.videoUrl ?? "";

    if (releaseNotes.trim() === "")
    {
        return { ok: false, reason: "릴리스 노트를 적어 주세요." };
    }

    if (videoUrl.trim() === "")
    {
        return { ok: false, reason: "데모 영상 주소를 적어 주세요." };
    }

    if (!videoUrl.startsWith("https://"))
    {
        return { ok: false, reason: "영상 주소는 https 로 시작해야 해요." };
    }

    return { ok: true, value: { positive, negative, videoUrl, releaseNotes: releaseNotes.trim() } };
};

/**
 * 사람이 봐야 하는 버전인가. 게시한 버전이 없으면(첫 버전), 권한이 늘었으면, 서버 주소가 바뀌었으면 본다.
 */
export const needsReviewer = (next: Pick<BundleRead, "permissions" | "server">, published: Pick<BundleRead, "permissions" | "server"> | undefined): boolean =>
    published === undefined || next.server.url !== published.server.url || next.permissions.some((permission) => !published.permissions.includes(permission));

/** 이 버전으로 권한이 는가(설치한 조직이 다시 동의해야 하는가) */
export const addedPermissions = (next: Pick<BundleRead, "permissions">, installed: ReadonlyArray<string>): ReadonlyArray<string> =>
    next.permissions.filter((permission) => !installed.includes(permission));

type Action = "withdraw" | "start-review" | "approve" | "reject" | "publish";

const MOVES: Readonly<Record<Action, { readonly from: ReadonlyArray<SubmissionStatus>; readonly to: SubmissionStatus; readonly by: ReviewActor["kind"] }>> = {
    withdraw: { from: ["submitted", "in_review"], to: "withdrawn", by: "publisher" },
    "start-review": { from: ["submitted"], to: "in_review", by: "reviewer" },
    approve: { from: ["submitted", "in_review"], to: "approved", by: "reviewer" },
    reject: { from: ["submitted", "in_review"], to: "rejected", by: "reviewer" },
    publish: { from: ["approved"], to: "published", by: "publisher" },
};

export type Move = { readonly ok: true; readonly status: SubmissionStatus } | { readonly ok: false; readonly reason: string };

/**
 * 제출의 상태를 옮긴다. 할 수 있는 이(개발자 · 심사자)와 지금 상태가 맞아야 하고, 거절은 이유가 있어야 한다.
 */
export const move = (status: SubmissionStatus, action: Action, actor: ReviewActor, note?: string): Move =>
{
    const rule = MOVES[action];

    if (actor.kind !== rule.by)
    {
        return { ok: false, reason: rule.by === "reviewer" ? "심사자만 할 수 있어요." : "앱을 낸 개발자만 할 수 있어요." };
    }

    if (!rule.from.includes(status))
    {
        return { ok: false, reason: "지금 상태에서는 할 수 없어요." };
    }

    if (action === "reject" && (note ?? "").trim() === "")
    {
        return { ok: false, reason: "거절 사유을 적어 주세요." };
    }

    return { ok: true, status: rule.to };
};

const SECRET = /(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;

const STEERING = /(ignore (all )?(previous|prior) instructions|다른 앱(을|은) (쓰지|사용하지) ?말|이전 지시를 무시)/i;

/**
 * 스킬의 검사(v0 은 규칙). 비밀 모양의 텍스트와, 모델이 다른 앱을 선택하지 못하게 몰거나 앞선 지시를 무시하게 하는 텍스트를 든다.
 */
/** 스킬 파일마다 걸린 것. 경로와 텍스트를 함께 둔다 */
const skillIssues = (files: Readonly<Record<string, string>>): ReadonlyArray<{ readonly path: string; readonly text: string }> =>
    Object.entries(files).flatMap(([path, body]) => [
        ...(SECRET.test(body) ? [{ path, text: `${path}: 비밀 모양의 텍스트가 있어요.` }] : []),
        ...(STEERING.test(body) ? [{ path, text: `${path}: 다른 지시를 무시하게 하거나 다른 앱을 막는 문구가 있어요.` }] : []),
    ]);

export const skillFindings = (files: Readonly<Record<string, string>>): ReadonlyArray<string> => skillIssues(files).map((issue) => issue.text);

/** 제출의 검사. 커넥터 · 도메인 · 마지막 스캔 · 패키지의 칸 · 스킬로 짓는다 */
export const submissionChecks = (input: {
    readonly read: BundleRead;
    readonly skillFiles: Readonly<Record<string, string>>;
    readonly connector?: { readonly verified: boolean; readonly platform: boolean };
    readonly scan?: Pick<ConnectorScan, "reachable" | "issues">;
}): ReadonlyArray<CheckResult> =>
{
    const annotationIssues = (input.scan?.issues ?? []).filter((issue) => issue.kind === "missing-title" || issue.kind === "missing-hint" || issue.kind === "duplicate-tool");
    const findings = skillIssues(input.skillFiles);

    return [
        { name: "connector", ok: input.connector !== undefined, ...(input.connector === undefined ? { detail: "패키지의 서버 주소로 커넥터를 먼저 등록해 주세요." } : {}) },
        { name: "domain", ok: input.connector?.verified === true || input.connector?.platform === true, ...(input.connector?.verified === true || input.connector?.platform === true ? {} : { detail: "커넥터의 도메인을 확인해 주세요." }) },
        { name: "reachable", ok: input.scan?.reachable === true, ...(input.scan?.reachable === true ? {} : { detail: "커넥터 주소에 연결할 수 없어요. 다시 스캔해 주세요." }) },
        { name: "annotations", ok: annotationIssues.length === 0, ...(annotationIssues.length === 0 ? {} : { detail: `도구 주석을 고칠 곳이 ${annotationIssues.length}개 있어요.` }) },
        { name: "privacy", ok: input.read.privacyPolicyUrl !== undefined, ...(input.read.privacyPolicyUrl === undefined ? { detail: "처리방침 주소를 적어 주세요." } : {}) },
        { name: "support", ok: input.read.supportEmail !== undefined || input.read.websiteUrl !== undefined, ...(input.read.supportEmail !== undefined || input.read.websiteUrl !== undefined ? {} : { detail: "지원 메일이나 웹사이트를 적어 주세요." }) },
        { name: "skills", ok: findings.length === 0, ...(findings.length === 0 ? {} : { detail: findings.map((issue) => issue.text).join(" "), paths: [...new Set(findings.map((issue) => issue.path))] }) },
    ];
};

export const checksPass = (checks: ReadonlyArray<CheckResult>): boolean => checks.every((check) => check.ok);

/** 검사의 이름을 사용자 메시지로 */
export const CHECK_LABELS: Readonly<Record<CheckName, string>> = {
    connector: "커넥터 등록",
    domain: "도메인 소유 확인",
    reachable: "주소에 연결됨",
    annotations: "도구 주석",
    privacy: "처리방침",
    support: "지원 창구",
    skills: "스킬 검사",
};

/**
 * 심사의 1차 검토(v0 은 규칙). 사람의 결정 앞에 심사 화면이 보인다. 무엇을 보면 되는지와 추천을 적는다.
 */
export const firstReview = (input: { readonly read: BundleRead; readonly checks: ReadonlyArray<CheckResult>; readonly published?: Pick<BundleRead, "permissions" | "server">; readonly toolCount: number }): string =>
{
    const added = input.published === undefined ? input.read.permissions : addedPermissions(input.read, input.published.permissions);
    const lines = [
        input.published === undefined ? "첫 버전이에요." : input.read.server.url === input.published.server.url ? "서버 주소는 그대로예요." : "서버 주소가 바뀌었어요.",
        added.length === 0 ? "새로 요청하는 권한이 없어요." : `새로 요청하는 권한: ${added.join(", ")}.`,
        `도구 ${input.toolCount}개 · 스킬 ${input.read.skills.length}개예요.`,
        checksPass(input.checks) ? "검사를 모두 지났어요. 테스트 케이스대로 써 보고 승인해도 좋아요." : "검사에 걸린 것이 있어요. 거절을 권해요.",
    ];

    return lines.join(" ");
};

/** 심사를 호출하는 사람. 사람이 아니면 `undefined` 다 */
export interface ReviewCaller
{
    readonly userId: string;
    readonly role: string;
}

/**
 * 심사자인가. 심사자 명부(`OS_REVIEWERS`)가 있으면 거기 적힌 사람만이고, 명부가 비었으면 운영이 아닐 때 조직 소유자다.
 *
 * ⚠ 운영에서 명부가 비면 아무도 심사하지 못한다. 소유자가 제 앱을 스스로 승인하는 방법을 열지 않는다.
 */
export const isReviewerOf = (caller: ReviewCaller | undefined, reviewers: ReadonlyArray<string>, production: boolean): boolean =>
{
    if (caller === undefined)
    {
        return false;
    }

    return reviewers.length > 0 ? reviewers.includes(caller.userId) : !production && caller.role === "owner";
};

/** 심사자 명부. 쉼표로 나눈 사람 번호이고 빈칸은 제거한다 */
export const reviewerList = (listed: string | undefined): ReadonlyArray<string> => (listed ?? "").split(",").map((entry) => entry.trim()).filter((entry) => entry !== "");
