import { Schema } from "effect";

import { paths } from "./paths";

/**
 * 스토어 · 개발자 화면이 읽는 답의 모양(7c). 커널의 `StoreConnector` 를 화면에 필요한 칸만 읽는다. 모르는 칸은 버린다.
 */
export const Variable = Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
    required: Schema.Boolean,
});

/** 앱의 로고 자리(커널의 `AppLogo`): 창의 정적 파일이거나 스토어 목록의 판에 담긴 로고 */
export const AppLogoView = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("file"), path: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("listing"), slug: Schema.String, versionId: Schema.String }),
]);

export type AppLogoView = typeof AppLogoView.Type;

/** 로고 자리를 `<img>` 의 주소로 바꾼다 */
export const logoSrc = (logo: AppLogoView | undefined): string | undefined =>
    logo === undefined ? undefined : logo.kind === "file" ? logo.path : paths.storeAppLogoApi(logo.slug, logo.versionId);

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
});

export type DevConnectorRow = typeof DevConnectorRow.Type;

export const PublisherView = Schema.Struct({
    id: Schema.String,
    displayName: Schema.String,
    website: Schema.optionalKey(Schema.String),
    supportEmail: Schema.optionalKey(Schema.String),
});

export type PublisherView = typeof PublisherView.Type;

/** 스캔이 든 것 하나를 사람의 말로 옮긴다 */
export const issueText = (issue: typeof ScanIssue.Type): string =>
{
    switch (issue.kind)
    {
        case "unreachable":
            return "서버에 닿지 않아요.";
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

/** 읽어 둔 묶음(판의 `read`) 가운데 화면에 쓰는 칸 */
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
    skills: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String })),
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
    listing: Schema.optionalKey(Schema.Struct({ slug: Schema.String, versionId: Schema.String })),
});

export type DevBundleView = typeof DevBundleView.Type;

export const CheckView = Schema.Struct({ name: Schema.String, ok: Schema.Boolean, detail: Schema.optionalKey(Schema.String) });

export type CheckView = typeof CheckView.Type;

export const CaseView = Schema.Struct({ prompt: Schema.String, tool: Schema.optionalKey(Schema.String), expected: Schema.String });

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

export const StoreAppView = Schema.Struct({
    listing: Schema.Struct({ id: Schema.String, slug: Schema.String, versionId: Schema.String, publishedAt: Schema.String }),
    read: BundleReadView,
    publisherName: Schema.String,
    installs: Schema.Number,
    logo: Schema.optionalKey(AppLogoView),
    installed: Schema.optionalKey(Schema.Struct({ versionId: Schema.String, outdated: Schema.Boolean, addedPermissions: Schema.Array(Schema.String) })),
});

export type StoreAppView = typeof StoreAppView.Type;

export const OpenTargetView = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("installed"), appId: Schema.String, name: Schema.String, prompt: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("store"), slug: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("missing") }),
]);

export type OpenTargetView = typeof OpenTargetView.Type;

/** 제출의 상태를 배지로 */
export const SUBMISSION_STATUS: Readonly<Record<SubmissionStatus, { readonly label: string; readonly tone: "secondary" | "outline" | "destructive" }>> = {
    submitted: { label: "심사 대기", tone: "outline" },
    in_review: { label: "심사 중", tone: "outline" },
    approved: { label: "승인됨", tone: "secondary" },
    rejected: { label: "거절됨", tone: "destructive" },
    published: { label: "게시됨", tone: "secondary" },
    withdrawn: { label: "거둠", tone: "outline" },
};

/** 심사의 사건을 한 줄로 */
export const eventText = (event: EventView): string =>
{
    const who = event.actor.kind === "publisher" ? "개발자" : event.actor.kind === "reviewer" ? "심사자" : event.actor.kind === "agent" ? "1차 검토" : "시스템";
    const what: Readonly<Record<string, string>> = {
        submitted: "제출했어요",
        withdrawn: "거뒀어요",
        "review-started": "심사를 시작했어요",
        approved: "승인했어요",
        rejected: "거절했어요",
        published: "게시했어요",
        "agent-note": "검토했어요",
    };

    return `${who} · ${what[event.kind] ?? event.kind}`;
};

/** 검사의 이름을 사람의 말로 */
export const CHECK_NAMES: Readonly<Record<string, string>> = {
    connector: "커넥터 등록",
    domain: "도메인 소유 확인",
    reachable: "서버에 닿음",
    annotations: "도구 주석",
    privacy: "처리방침",
    support: "지원 창구",
    skills: "스킬 검사",
};
