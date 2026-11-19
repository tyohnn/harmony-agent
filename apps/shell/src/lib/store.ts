import { Schema } from "effect";

import { paths } from "./paths";

/**
 * 스토어 화면이 읽는 답의 모양(7c). 개발자 화면은 콘솔(`apps/console`)로 옮겼다. 커널의 `StoreConnector` 를 화면에 필요한 칸만 읽는다. 모르는 칸은 버린다.
 */
export const Variable = Schema.Struct({
    name: Schema.String,
    label: Schema.String,
    description: Schema.optionalKey(Schema.String),
    required: Schema.Boolean,
});

/** 앱의 로고 자리(커널의 `AppLogo`): 창의 정적 파일이거나 스토어 목록의 버전에 담긴 로고 */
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
    auth: Schema.Struct({ type: Schema.Literals(["none", "oauth"]) }),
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
    connections: Schema.Array(Schema.Struct({ appId: Schema.String, label: Schema.optionalKey(Schema.String) })),
    mine: Schema.Boolean,
    methods: Schema.Array(Schema.Literal("oauth")),
});

export type StoreConnectorRow = typeof StoreConnectorRow.Type;

/** 스캔이 든 것 하나를 사용자 메시지로 옮긴다 */
export const issueText = (issue: typeof ScanIssue.Type): string =>
{
    switch (issue.kind)
    {
        case "unreachable":
            return "연결 주소에 연결할 수 없어요.";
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

/** 커넥터의 연결 방식을 한 줄로. 연결은 로그인 하나이거나 필요 없다(2026-11-18) */
export const authLabel = (methods: ReadonlyArray<"oauth">): string => (methods.includes("oauth") ? "로그인" : "연결 없이 써요");

/** 앱에 든 스킬 하나(패키지의 `skills/<이름>/SKILL.md`). 앱 개발자의 것이라 화면은 읽기 전용으로 보인다 */
export const AppSkillView = Schema.Struct({ name: Schema.String, description: Schema.String });

export type AppSkillView = typeof AppSkillView.Type;

/** 읽어 둔 묶음(버전의 `read`) 가운데 화면에 쓰는 칸 */
export const BundleReadView = Schema.Struct({
    appId: Schema.String,
    version: Schema.String,
    displayName: Schema.String,
    description: Schema.optionalKey(Schema.String),
    longDescription: Schema.optionalKey(Schema.String),
    developerName: Schema.optionalKey(Schema.String),
    category: Schema.optionalKey(Schema.String),
    categories: Schema.optionalKey(Schema.Array(Schema.String)),
    websiteUrl: Schema.optionalKey(Schema.String),
    privacyPolicyUrl: Schema.optionalKey(Schema.String),
    termsUrl: Schema.optionalKey(Schema.String),
    supportEmail: Schema.optionalKey(Schema.String),
    prompts: Schema.Array(Schema.String),
    server: Schema.Struct({ name: Schema.String, url: Schema.String }),
    permissions: Schema.Array(Schema.String),
    skills: Schema.Array(AppSkillView),
});

export type BundleReadView = typeof BundleReadView.Type;

export const StoreAppView = Schema.Struct({
    listing: Schema.Struct({ id: Schema.String, slug: Schema.String, versionId: Schema.String, publishedAt: Schema.String }),
    read: BundleReadView,
    publisherName: Schema.String,
    installs: Schema.Number,
    logo: Schema.optionalKey(AppLogoView),
    installed: Schema.optionalKey(Schema.Struct({ versionId: Schema.String, outdated: Schema.Boolean, addedPermissions: Schema.Array(Schema.String) })),
    /** 서버의 인증(이은 커넥터의 마지막 스캔). `oauth` 일 때만 「추가」하자마자 로그인으로 간다(`storeConnectsOnAdd`) */
    auth: Schema.Literals(["none", "oauth", "unknown"]),
});

export type StoreAppView = typeof StoreAppView.Type;

/** 스토어 앱의 지금 버전의 파일(`GET /api/store/apps/[slug]/files`). DB 에는 스킬의 `SKILL.md` 글만 있어 경로는 `skills/<이름>/SKILL.md` 들이다 */
export const ListingFiles = Schema.Struct({
    versionId: Schema.String,
    version: Schema.String,
    files: Schema.Array(Schema.Struct({ path: Schema.String, content: Schema.String })),
});

export type ListingFiles = typeof ListingFiles.Type;

export const OpenTargetView = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("installed"), appId: Schema.String, name: Schema.String, prompt: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("store"), slug: Schema.String }),
    Schema.Struct({ kind: Schema.Literal("missing") }),
]);

export type OpenTargetView = typeof OpenTargetView.Type;

/** 스토어 앱마다 사용 현황. `usage` 는 이 조직의 최근 30일, `popularity` 는 모든 조직의 합이고 키는 앱 번호다 */
export const StoreSkillUsage = Schema.Struct({
    usage: Schema.Record(Schema.String, Schema.Struct({ adopters: Schema.Number, runs: Schema.Number })),
    popularity: Schema.Record(Schema.String, Schema.Number),
});

export type StoreSkillUsage = typeof StoreSkillUsage.Type;

/** 스토어에 게시된 독립 스킬 한 줄(탐색에 앱의 스킬과 함께 선다). 파일은 싣지 않는다 */
export const StandaloneSkillView = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.String,
    categories: Schema.Array(Schema.String),
    publisherName: Schema.String,
    version: Schema.Number,
    publishedAt: Schema.String,
    adds: Schema.Number,
    added: Schema.Boolean,
    fileCount: Schema.Number,
});

export type StandaloneSkillView = typeof StandaloneSkillView.Type;

/** 이 조직이 업로드한 독립 스킬의 줄 */
export const SkillListingRow = Schema.Struct({
    id: Schema.String,
    sourceSkillId: Schema.String,
    name: Schema.String,
    description: Schema.String,
    version: Schema.Number,
    categories: Schema.Array(Schema.String),
    status: Schema.Literals(["submitted", "published", "rejected", "withdrawn"]),
    submittedAt: Schema.String,
    reason: Schema.optionalKey(Schema.String),
    fileCount: Schema.Number,
});

export type SkillListingRow = typeof SkillListingRow.Type;
