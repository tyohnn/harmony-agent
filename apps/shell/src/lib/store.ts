import { Schema } from "effect";

/**
 * 스토어 · 개발자 화면이 읽는 답의 모양(7c). 커널의 `StoreConnector` 를 화면에 필요한 칸만 읽는다. 모르는 칸은 버린다.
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
