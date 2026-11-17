import type { Tone } from "@os-playground/blocks/tone";
import { Schema } from "effect";

/**
 * 콘솔이 읽는 답의 모양(7c · 7d). 커널의 답을 화면에 필요한 칸만 읽는다. 모르는 칸은 버린다.
 */
export const Variable = Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
    required: Schema.Boolean,
});

export const ConnectorView = Schema.Struct({
    id: Schema.String,
    slug: Schema.String,
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    url: Schema.String,
    variables: Schema.optionalKey(Schema.Array(Variable)),
    owner: Schema.Struct({ kind: Schema.Literals(["platform", "publisher"]) }),
    auth: Schema.Struct({ type: Schema.Literals(["none", "oauth", "api_key"]) }),
    category: Schema.optionalKey(Schema.String),
    docsUrl: Schema.optionalKey(Schema.String),
    logo: Schema.optionalKey(Schema.String),
    status: Schema.Literals(["registered", "verified", "broken"]),
    verifiedAt: Schema.optionalKey(Schema.String),
    challengeBase: Schema.optionalKey(Schema.String),
});

export type ConnectorView = typeof ConnectorView.Type;

export const ScanTool = Schema.Struct({
    name: Schema.String,
    title: Schema.optionalKey(Schema.String),
    description: Schema.optionalKey(Schema.String),
    annotations: Schema.optionalKey(Schema.Struct({ readOnlyHint: Schema.optionalKey(Schema.Boolean), destructiveHint: Schema.optionalKey(Schema.Boolean) })),
    widget: Schema.Boolean,
});

export const ScanIssue = Schema.Struct({ kind: Schema.String, tool: Schema.optionalKey(Schema.String), hint: Schema.optionalKey(Schema.String) });

export const ScanView = Schema.Struct({
    at: Schema.String,
    reachable: Schema.Boolean,
    auth: Schema.Literals(["none", "oauth", "unknown"]),
    listed: Schema.Boolean,
    tools: Schema.Array(ScanTool),
    events: Schema.Boolean,
    issues: Schema.Array(ScanIssue),
});

export type ScanView = typeof ScanView.Type;

export const StoreConnectorRow = Schema.Struct({
    connector: ConnectorView,
    scan: Schema.optionalKey(ScanView),
    installed: Schema.Boolean,
    mine: Schema.Boolean,
    methods: Schema.Array(Schema.Literals(["oauth", "api_key"])),
});

export type StoreConnectorRow = typeof StoreConnectorRow.Type;

export const DevConnectorRow = Schema.Struct({
    ...StoreConnectorRow.fields,
    challenge: Schema.Struct({ url: Schema.String, token: Schema.String }),
    /** 콘솔에서 맺은 OAuth 연결(B2). 스캔이 이 토큰으로 지켜지는 서버의 도구를 읽는다 */
    connection: Schema.optionalKey(Schema.Struct({
        status: Schema.Literals(["none", "connected", "needs-reconnect"]),
        reason: Schema.optionalKey(Schema.String),
        scope: Schema.optionalKey(Schema.String),
        expiresAt: Schema.optionalKey(Schema.String),
        redirectUri: Schema.optionalKey(Schema.String),
    })),
});

export type DevConnectorRow = typeof DevConnectorRow.Type;

export const PublisherView = Schema.Struct({
    id: Schema.String,
    displayName: Schema.String,
    website: Schema.optionalKey(Schema.String),
    supportEmail: Schema.optionalKey(Schema.String),
});

export type PublisherView = typeof PublisherView.Type;

/** 스캔이 든 것 하나를 사용자 메시지로 옮긴다 */
export const issueText = (issue: typeof ScanIssue.Type): string =>
{
    switch (issue.kind)
    {
        case "unreachable":
            return "커넥터 주소에 연결할 수 없어요.";
        case "auth-unreadable":
            return "로그인 정보를 읽지 못했어요.";
        case "missing-title":
            return `${issue.tool ?? "도구"}에 제목이 없어요.`;
        case "missing-hint":
            return `${issue.tool ?? "도구"}에 ${issue.hint ?? "힌트"} 주석이 없어요.`;
        case "duplicate-tool":
            return `${issue.tool ?? "도구"} 이름이 겹쳐요.`;
        default:
            return "확인할 것이 있어요.";
    }
};

/** 커넥터의 연결 방식을 한 줄로 */
export const authLabel = (methods: ReadonlyArray<"oauth" | "api_key">): string =>
    methods.length === 0 ? "연결 없이 써요" : methods.length === 2 ? "로그인 · API 키" : methods[0] === "oauth" ? "로그인" : "API 키";

export const CaseView = Schema.Struct({ description: Schema.optionalKey(Schema.String), prompt: Schema.String, tool: Schema.optionalKey(Schema.String), expected: Schema.String });

export const PublicationView = Schema.Struct({
    countries: Schema.Array(Schema.String),
    translations: Schema.Record(Schema.String, Schema.Struct({ subtitle: Schema.optionalKey(Schema.String), description: Schema.optionalKey(Schema.String) })),
    releaseNotes: Schema.optionalKey(Schema.String),
    demoRecordingUrl: Schema.optionalKey(Schema.String),
});

export type PublicationView = typeof PublicationView.Type;

/** 다시 내보낸 리뷰 계정. 비밀번호는 없고 저장됐는지만 온다 */
export const AccountView = Schema.Struct({
    method: Schema.Literals(["password", "email"]),
    loginUrl: Schema.optionalKey(Schema.String),
    tenant: Schema.optionalKey(Schema.String),
    username: Schema.optionalKey(Schema.String),
    steps: Schema.optionalKey(Schema.String),
    invited: Schema.optionalKey(Schema.Boolean),
    hasPassword: Schema.Boolean,
});

export type AccountView = typeof AccountView.Type;

export const ReviewDraftView = Schema.Struct({
    draft: Schema.optionalKey(Schema.Struct({ videoUrl: Schema.optionalKey(Schema.String), releaseNotes: Schema.optionalKey(Schema.String), account: Schema.optionalKey(AccountView), accountUnreadable: Schema.optionalKey(Schema.Literal(true)) })),
    reviewEmail: Schema.optionalKey(Schema.String),
    publication: PublicationView,
});

/** 읽어 둔 패키지(버전의 `read`) 가운데 화면에 쓰는 칸 */
export const BundleReadView = Schema.Struct({
    appId: Schema.String,
    version: Schema.String,
    displayName: Schema.String,
    description: Schema.optionalKey(Schema.String),
    longDescription: Schema.optionalKey(Schema.String),
    developerName: Schema.optionalKey(Schema.String),
    category: Schema.optionalKey(Schema.String),
    websiteUrl: Schema.optionalKey(Schema.String),
    privacyPolicyUrl: Schema.optionalKey(Schema.String),
    termsUrl: Schema.optionalKey(Schema.String),
    supportEmail: Schema.optionalKey(Schema.String),
    prompts: Schema.Array(Schema.String),
    server: Schema.Struct({ name: Schema.String, url: Schema.String }),
    permissions: Schema.Array(Schema.String),
    skills: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String, path: Schema.optionalKey(Schema.String) })),
    review: Schema.optionalKey(Schema.Struct({ positive: Schema.Array(CaseView), negative: Schema.Array(CaseView) })),
    publication: Schema.optionalKey(PublicationView),
});

export type BundleReadView = typeof BundleReadView.Type;

export const SubmissionStatus = Schema.Literals(["submitted", "in_review", "approved", "rejected", "published", "withdrawn"]);

export type SubmissionStatus = typeof SubmissionStatus.Type;

export const VersionView = Schema.Struct({
    id: Schema.String,
    bundleId: Schema.String,
    hash: Schema.String,
    read: BundleReadView,
    connectorId: Schema.optionalKey(Schema.String),
    createdAt: Schema.String,
    submission: Schema.optionalKey(Schema.Struct({ id: Schema.String, status: SubmissionStatus })),
});

export type VersionView = typeof VersionView.Type;

export const DevBundleView = Schema.Struct({
    bundle: Schema.Struct({ id: Schema.String, appId: Schema.String }),
    versions: Schema.Array(VersionView),
    listing: Schema.optionalKey(Schema.Struct({ slug: Schema.String, versionId: Schema.String, approvedTools: Schema.optionalKey(Schema.Array(Schema.String)) })),
});

export type DevBundleView = typeof DevBundleView.Type;

export const CheckView = Schema.Struct({ name: Schema.String, ok: Schema.Boolean, detail: Schema.optionalKey(Schema.String), paths: Schema.optionalKey(Schema.Array(Schema.String)) });

export type CheckView = typeof CheckView.Type;


export const EventView = Schema.Struct({
    at: Schema.String,
    actor: Schema.Struct({ kind: Schema.Literals(["publisher", "reviewer", "agent", "system"]) }),
    kind: Schema.String,
    note: Schema.optionalKey(Schema.String),
});

export type EventView = typeof EventView.Type;

export const SubmissionScreenView = Schema.Struct({
    submission: Schema.Struct({
        id: Schema.String,
        status: SubmissionStatus,
        needsReviewer: Schema.Boolean,
        checks: Schema.Array(CheckView),
        review: Schema.Struct({ positive: Schema.Array(CaseView), negative: Schema.Array(CaseView), videoUrl: Schema.optionalKey(Schema.String), releaseNotes: Schema.String }),
        createdAt: Schema.String,
    }),
    version: Schema.Struct({ id: Schema.String, read: BundleReadView, hash: Schema.String }),
    skillFiles: Schema.Record(Schema.String, Schema.String),
    events: Schema.Array(EventView),
    account: Schema.optionalKey(Schema.String),
    hasAccount: Schema.Boolean,
    publisherName: Schema.optionalKey(Schema.String),
    role: Schema.optionalKey(Schema.Struct({ reviewer: Schema.Boolean, owner: Schema.Boolean })),
});

export type SubmissionScreenView = typeof SubmissionScreenView.Type;

/** 제출의 상태를 배지로 */
export const SUBMISSION_STATUS: Readonly<Record<SubmissionStatus, { readonly label: string; readonly tone: Tone }>> = {
    submitted: { label: "심사 대기", tone: "neutral" },
    in_review: { label: "심사 중", tone: "info" },
    approved: { label: "승인됨", tone: "success" },
    rejected: { label: "거절됨", tone: "danger" },
    published: { label: "게시됨", tone: "success" },
    withdrawn: { label: "취소됨", tone: "neutral" },
};

/** 심사의 이벤트를 한 줄로 */
export const eventText = (event: EventView): string =>
{
    const who = event.actor.kind === "publisher" ? "개발자" : event.actor.kind === "reviewer" ? "심사자" : event.actor.kind === "agent" ? "1차 검토" : "시스템";
    const what: Readonly<Record<string, string>> = {
        submitted: "제출했어요",
        withdrawn: "취소했어요",
        "review-started": "심사를 시작했어요",
        approved: "승인했어요",
        rejected: "거절했어요",
        published: "게시했어요",
        "agent-note": "검토했어요",
    };

    return `${who} · ${what[event.kind] ?? event.kind}`;
};

/** 검사의 이름을 사용자 메시지로 */
export const CHECK_NAMES: Readonly<Record<string, string>> = {
    connector: "커넥터 등록",
    domain: "도메인 소유 확인",
    reachable: "주소에 연결됨",
    annotations: "도구 주석",
    privacy: "처리방침",
    support: "지원 창구",
    skills: "스킬 검사",
};
