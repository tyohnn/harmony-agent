/**
 * 앱의 OAuth 연결을 화면에 어떻게 세울지(7b-2). 연결 상태 · 다시 연결해야 하는 이유 · 콜백에서 돌아온 결과를 배지 · 한 줄 · 단추로 옮긴다.
 *
 * ⚠ 지켜지지 않는 앱(`protected: false`)에는 아무것도 세우지 않는다. 연결할 것이 없다.
 * ⚠ 콜백의 결과는 주소의 `app-connect=<앱>:<결과>` 로 돌아온다. 그 앱의 것일 때만 읽는다.
 * ⚠ 그 연결을 맺고 끊을 수 없는 사람(`manageable: false`, 조직 전체 연결을 보는 구성원 등)에게는 상태만 보이고 단추를 세우지 않는다.
 * ⚠ 앱이 `openai/profile` 도구를 두었으면 연결됨 옆에 그 계정의 이름을 한 줄로 세운다(「김하나 계정」). 계정이 여럿인 사람이 어느 계정인지 안다.
 * ⚠ 범위가 모자란 도구가 있어도 연결됨이다(2026-11-06 에 다시 정함). 모자란 범위가 있으면 「권한 더 받기」를 함께 세운다. 누르면 받은 범위와
 *    모자란 범위를 합쳐 다시 인가하고, 그 도구만 다시 쓸 수 있게 된다.
 */
import { Schema } from "effect";

export type ConnectionState = "not-connected" | "connected" | "needs-reconnect";

export interface ConnectionInfo
{
    readonly state: ConnectionState;
    readonly protected: boolean;
    readonly reason?: string;
    /** 키를 넣어 연결했으면 `api_key` 다(7c-1) */
    readonly method?: "api_key";
    /** 사람이 선택할 수 있는 연결 방식. 없으면 로그인(OAuth) 하나다 */
    readonly methods?: ReadonlyArray<"oauth" | "api_key">;
    /** 호출한 사람이 이 연결을 맺고 끊을 수 있는가. 없으면 그럴 수 있다고 본다 */
    readonly manageable?: boolean;
    /** 연결한 계정(앱의 `openai/profile` 도구가 알려 준 것). 연결됨일 때만 쓴다 */
    readonly account?: { readonly label: string };
    /** 연결됨이지만 모자란 범위. 있으면 「권한 더 받기」가 선다 */
    readonly missingScope?: string;
    /** 범위가 모자라 막힌 도구의 이름 */
    readonly blockedTools?: ReadonlyArray<string>;
}

/** 연결 하나를 읽는 창구(`GET /api/apps/[id]/oauth`)의 답. 표 · 상세의 버전 · 연결 단추가 이 하나를 나눠 쓴다 */
export const ConnectionInfoSchema = Schema.Struct({
    state: Schema.Literals(["not-connected", "connected", "needs-reconnect"]),
    protected: Schema.Boolean,
    reason: Schema.optionalKey(Schema.String),
    method: Schema.optionalKey(Schema.Literal("api_key")),
    methods: Schema.optionalKey(Schema.Array(Schema.Literals(["oauth", "api_key"]))),
    manageable: Schema.optionalKey(Schema.Boolean),
    account: Schema.optionalKey(Schema.Struct({ id: Schema.String, label: Schema.String })),
    missingScope: Schema.optionalKey(Schema.String),
    blockedTools: Schema.optionalKey(Schema.Array(Schema.String)),
});

export interface ConnectionCopy
{
    readonly badge: string;
    readonly tone: "outline" | "secondary" | "destructive";
    /** 다시 연결해야 하는 이유이나 콜백에서 실패한 이유. 없으면 서지 않는다 */
    readonly note?: string;
    /** 누를 단추. 맺고 끊을 수 없는 사람에게는 없다 */
    readonly action?: "connect" | "reconnect" | "disconnect";
    readonly actionLabel?: string;
    /** 범위가 모자랄 때 함께 세우는 「권한 더 받기」. 맺고 끊을 수 없는 사람에게는 없다 */
    readonly stepUpLabel?: string;
}

export const CONNECTION_LABELS = {
    connect: "연결하기",
    reconnect: "다시 연결",
    disconnect: "연결 끊기",
    stepUp: "권한 더 받기",
    connected: "연결됨",
    notConnected: "연결 안 됨",
    needsReconnect: "로그인 만료",
    loadFailed: "연결 상태를 읽지 못했어요.",
    key: "API 키 넣기",
    changeKey: "API 키 바꾸기",
    keyLabel: "API 키",
    keyHint: "키는 저장한 뒤 다시 보이지 않아요. 에이전트가 이 앱을 호출할 때만 써요.",
    saveKey: "저장",
    cancel: "닫기",
} as const;

const REASONS: Readonly<Record<string, string>> = {
    revoked: "연결이 끊겼어요.",
    expired: "연결이 만료됐어요. 다시 연결하면 다시 인증해요.",
    "server-changed": "앱 주소가 바뀌었어요.",
    unreadable: "저장한 연결 정보를 읽지 못했어요.",
};

/** 범위가 모자란 연결의 한 줄. 계정 이름보다 먼저 선다(지금 할 일이 있다) */
const SHORT_SCOPE = "권한이 더 있어야 쓸 수 있는 기능이 있어요.";

const FAILURES: Readonly<Record<string, string>> = {
    denied: "연결을 거절했어요.",
    "expired-flow": "시간이 지나 연결하지 못했어요. 다시 해 주세요.",
    forbidden: "이 연결은 맺을 수 없어요.",
};

/** 맺고 끊을 수 없는 사람에게는 상태만 남긴다 */
const viewOnly = (copy: ConnectionCopy, info: ConnectionInfo): ConnectionCopy =>
{
    if (info.manageable !== false)
    {
        return copy;
    }

    const { action: _action, actionLabel: _label, stepUpLabel: _stepUp, ...rest } = copy;

    return rest;
};

/** 주소의 `app-connect` 에서 이 앱의 결과를 읽는다. 다른 앱의 것이거나 없으면 `undefined` 다 */
export const callbackResult = (search: string, appId: string): string | undefined =>
{
    const value = new URLSearchParams(search).get("app-connect");
    const prefix = `${appId}:`;

    return value?.startsWith(prefix) === true ? value.slice(prefix.length) : undefined;
};

/** 화면에 세울 배지 · 한 줄 · 단추. 지켜지지 않는 앱이면 `undefined` 다 */
export const connectionCopy = (info: ConnectionInfo, callback?: string): ConnectionCopy | undefined =>
{
    if (!info.protected)
    {
        return undefined;
    }

    return viewOnly(copyOf(info, callback), info);
};

const copyOf = (info: ConnectionInfo, callback: string | undefined): ConnectionCopy =>
{
    if (info.state === "connected" && info.missingScope !== undefined)
    {
        return { badge: CONNECTION_LABELS.connected, tone: "secondary", note: SHORT_SCOPE, action: "disconnect", actionLabel: CONNECTION_LABELS.disconnect, stepUpLabel: CONNECTION_LABELS.stepUp };
    }

    if (info.state === "connected")
    {
        return { badge: CONNECTION_LABELS.connected, tone: "secondary", ...(info.account === undefined ? {} : { note: `${info.account.label} 계정` }), action: "disconnect", actionLabel: CONNECTION_LABELS.disconnect };
    }

    if (info.state === "needs-reconnect")
    {
        return { badge: CONNECTION_LABELS.needsReconnect, tone: "destructive", note: REASONS[info.reason ?? ""] ?? REASONS.revoked, action: "reconnect", actionLabel: CONNECTION_LABELS.reconnect };
    }

    const failed = callback === undefined || callback === "connected" ? undefined : FAILURES[callback] ?? "연결하지 못했어요. 다시 해 주세요.";

    return { badge: CONNECTION_LABELS.notConnected, tone: "outline", ...(failed === undefined ? {} : { note: failed }), action: "connect", actionLabel: CONNECTION_LABELS.connect };
};

/** 콜백 뒤에 돌아올 곳. 지금 주소에서 지난 결과(`app-connect`)를 뺀다 */
export const returnPath = (pathname: string, search: string): string =>
{
    const params = new URLSearchParams(search);

    params.delete("app-connect");

    const rest = params.toString();

    return rest === "" ? pathname : `${pathname}?${rest}`;
};

/** 로그인(OAuth) 단추를 세울지. 키만 받는 앱이면 세우지 않는다. 이미 연결했으면 「연결 끊기」라 늘 선다 */
export const showsLogin = (info: ConnectionInfo): boolean => info.state === "connected" || (info.methods ?? ["oauth"]).includes("oauth");

/** 키 단추의 글. 키를 받지 않는 앱이면 `undefined` 다. 키로 연결했으면 바꾸기다 */
export const keyAction = (info: ConnectionInfo): string | undefined =>
    !(info.methods ?? []).includes("api_key") ? undefined : info.state === "connected" && info.method === "api_key" ? CONNECTION_LABELS.changeKey : info.state === "connected" ? undefined : CONNECTION_LABELS.key;
