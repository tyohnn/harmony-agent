import { Option, Schema } from "effect";

import type { HostAction } from "./bridge";

/**
 * 앱 화면의 공유(2026-11-10, 3a). 사람이 세션 안의 화면 하나를 조직에 공유하면 그때의 화면을 복사해 두고, 링크를 연 사람은 그 복사본을 보기만 한다.
 *
 * ⚠ **공유는 복사본이다.** 도구의 입력 · 결과 · 화면 상태 · 프레임의 HTML 을 공유한 때 그대로 둔다. 원래 세션이 이어지거나 삭제돼도, 앱을 삭제해도 공유한 모습은
 *    그대로이고, 공유한 화면을 열 때 앱 서버를 호출하지 않는다.
 * ⚠ **공유한 화면은 보기만 한다**(`sharedViewAllows`). 도구 호출 · 상태 저장 · 말 보내기 · 파일 업로드 · 표시 방식 바꾸기는 거절하고 바깥 링크만 묻고 연다.
 * ⚠ 세션의 청중이 조직보다 좁으면(DM · 비공개 채널) 그 대화를 볼 수 없는 사람도 화면을 보게 되므로 사람에게 확인을 받는다(`shareNeedsConfirm`).
 */
export interface SharedWidget
{
    readonly appId: string;
    readonly toolUseId: string;
    readonly tool: string;
    readonly resourceUri: string;
    readonly flavor: "mcp-app" | "openai";
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: unknown;
    readonly toolMeta?: unknown;
}

/** 화면의 프레임. 앱 서버의 `resources/read` 가 준 HTML 과 그 `_meta` 다 */
export interface SnapshotResource
{
    readonly html: string;
    readonly mimeType?: string;
    readonly meta?: unknown;
}

/** 공유한 때의 화면 하나. DB 에서 읽을 때 이 모양으로 다시 읽는다(`readSnapshot`) */
export const WidgetSnapshotSchema = Schema.Struct({
    appId: Schema.String,
    appName: Schema.String,
    tool: Schema.String,
    resourceUri: Schema.String,
    flavor: Schema.Literals(["mcp-app", "openai"]),
    input: Schema.Record(Schema.String, Schema.Unknown),
    result: Schema.Unknown,
    toolMeta: Schema.optionalKey(Schema.Unknown),
    state: Schema.optionalKey(Schema.Unknown),
    resource: Schema.Struct({ html: Schema.String, mimeType: Schema.optionalKey(Schema.String), meta: Schema.optionalKey(Schema.Unknown) }),
});

export type WidgetSnapshot = typeof WidgetSnapshotSchema.Type;

/** DB · 창구에서 읽은 복사본. 모양이 틀리면 없다 */
export const readSnapshot = (value: unknown): WidgetSnapshot | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(WidgetSnapshotSchema)(value));

/** 복사본의 상한(UTF-8 로 적은 JSON 의 바이트). 공유 표가 앱 결과의 창고가 되지 않게 한다 */
export const SNAPSHOT_MAX = 1_000_000;

export type SnapshotOutcome = { readonly ok: true; readonly snapshot: WidgetSnapshot } | { readonly ok: false; readonly reason: "too-large" };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const without = (value: Readonly<Record<string, unknown>>, keys: ReadonlyArray<string>): Readonly<Record<string, unknown>> =>
    Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/**
 * 공유할 프레임의 `_meta`. 연결 · 프레임 도메인(`ui.csp.connectDomains` · `frameDomains`, `openai/widgetCSP` 의 `connect_domains` · `frame_domains`)과
 * 권한(`ui.permissions`, 카메라 등)을 걷고 자산 도메인과 나머지는 그대로 둔다.
 *
 * ⚠ 공유한 화면은 보기만 하므로 바깥으로 요청할 일이 없다. 열어 두면 앱의 스크립트가 누가 언제 공유를 열었는지 앱 서버로 보낼 수 있고, 앱을 삭제한 뒤에도 그렇다
 *    (보안 리뷰 2026-11-10). 서버가 서명하는 CSP · allow 와 화면 문서의 CSP 가 모두 이 값에서 나와 한 곳에서 함께 좁아진다.
 */
const sharedMeta = (meta: unknown): unknown =>
{
    if (!isRecord(meta))
    {
        return meta;
    }

    const ui = isRecord(meta.ui) ? { ...without(meta.ui, ["permissions"]), ...(isRecord(meta.ui.csp) ? { csp: without(meta.ui.csp, ["connectDomains", "frameDomains"]) } : {}) } : undefined;
    const legacy = meta["openai/widgetCSP"];

    return {
        ...meta,
        ...(ui === undefined ? {} : { ui }),
        ...(isRecord(legacy) ? { "openai/widgetCSP": without(legacy, ["connect_domains", "frame_domains"]) } : {}),
    };
};

/**
 * 공유한 화면의 프록시 iframe 과 화면 iframe 의 sandbox. 대화 안의 화면(`VIEW_SANDBOX`)에서 폼 제출(`allow-forms`)을 뺐다.
 *
 * ⚠ CSP 의 `default-src` 는 폼 제출을 막지 않는다. 보기만 하는 화면이 양식으로 바깥에 무엇을 보내지 못하게 sandbox 에서 닫는다(보안 리뷰 2026-11-10).
 */
export const SHARED_VIEW_SANDBOX = "allow-scripts allow-same-origin";

/** 공유할 복사본을 짓는다. 프레임의 `_meta` 는 바깥 요청을 걷은 것으로 둔다(`sharedMeta`). 상한을 넘으면 짓지 않는다 */
export const snapshotOf = (widget: SharedWidget, state: unknown, resource: SnapshotResource, appName: string): SnapshotOutcome =>
{
    const snapshot: WidgetSnapshot = {
        appId: widget.appId,
        appName,
        tool: widget.tool,
        resourceUri: widget.resourceUri,
        flavor: widget.flavor,
        input: widget.input,
        result: widget.result,
        ...(widget.toolMeta === undefined ? {} : { toolMeta: widget.toolMeta }),
        ...(state === undefined ? {} : { state }),
        resource: { ...resource, ...(resource.meta === undefined ? {} : { meta: sharedMeta(resource.meta) }) },
    };

    return new TextEncoder().encode(JSON.stringify(snapshot)).length > SNAPSHOT_MAX ? { ok: false, reason: "too-large" } : { ok: true, snapshot };
};

/** 화면이 뜬 세션의 넓이. 조직 전체(배포된 에이전트의 조직 세션) · 공개 채널 · 비공개 채널 · 한 사람(DM) 가운데 하나다 */
export type ShareSource = "org" | "public-channel" | "private-channel" | "person";

/** 조직의 공유 설정(7단계). 공개 링크를 허용하는가. 정한 적이 없으면 허용이다 */
export interface SharePolicy
{
    readonly publicLinks: boolean;
}

/**
 * 공개 링크를 켜도 되는가(7단계). 조직이 공개 링크를 막았으면 만든 사람 · 조직 소유자도 켜지 못한다(`public-links-off`).
 * 조직이 허용하면 끝낼 수 있는 사람(`canManageShare`)만 켠다
 */
export const publishVerdict = (share: { readonly createdBy: string }, viewer: { readonly userId: string; readonly owner: boolean }, policy: SharePolicy): "ok" | "forbidden" | "public-links-off" =>
    (!policy.publicLinks ? "public-links-off" : canManageShare(share, viewer) ? "ok" : "forbidden");

/** 조직의 공유 설정을 바꿀 수 있는가. 조직 소유자뿐이다 */
export const canSetSharePolicy = (viewer: { readonly owner: boolean }): boolean => viewer.owner;

/** 공유를 끝내고 공개 링크를 켜고 끌 수 있는가. 만든 사람과 조직 소유자다 */
export const canManageShare = (share: { readonly createdBy: string }, viewer: { readonly userId: string; readonly owner: boolean }): boolean =>
    viewer.owner || share.createdBy === viewer.userId;

/** 공개 링크로 보는 화면(2026-11-10, 3b). 로그인하지 않은 사람에게 주는 값이다 */
export interface PublicWidgetShare
{
    readonly appName: string;
    /** 복사본을 마지막으로 지은 때 */
    readonly sharedAt: string;
    readonly snapshot: WidgetSnapshot;
}

/**
 * 공유를 공개 링크로 보일 모양으로 옮긴다. 앱 이름 · 공유한 때 · 복사본만 싣는다.
 *
 * ⚠ 공유 번호 · 만든 사람 · 세션 · 화면 번호는 싣지 않는다. 조직 밖 사람에게 조직 안의 식별자를 흘리지 않는다(사람이 「앱 이름과 날짜만」을 선택했다).
 */
export const publicShareView = (share: { readonly updatedAt: string; readonly snapshot: WidgetSnapshot }): PublicWidgetShare =>
    ({ appName: share.snapshot.appName, sharedAt: share.updatedAt, snapshot: share.snapshot });

/** 조직에 공유할 때 사람에게 확인을 받아야 하는가. 그 대화를 볼 수 없는 사람이 생기면 받는다 */
export const shareNeedsConfirm = (source: ShareSource): boolean => source === "private-channel" || source === "person";

const SHARED_VIEW: Readonly<Record<HostAction["kind"], "allow" | "ask" | "deny">> = {
    "initialize": "allow",
    "initialized": "allow",
    "ping": "allow",
    "size": "allow",
    "log": "allow",
    "cancel": "allow",
    "navigation": "allow",
    "open-link": "ask",
    "call-tool": "deny",
    "list-tools": "deny",
    "list-resources": "deny",
    "list-templates": "deny",
    "read-resource": "deny",
    "upload-file": "deny",
    "file-url": "deny",
    "select-files": "deny",
    "request-modal": "deny",
    "send-message": "deny",
    "model-context": "deny",
    "display-mode": "deny",
    "open-in-app": "deny",
    "set-state": "deny",
    "close": "deny",
    "anchor": "deny",
    "pin-open": "deny",
    "comments-ready": "deny",
    "pins-offscreen": "deny",
    "invalid": "deny",
    "unknown": "deny",
};

/**
 * 공유한 화면이 청한 일을 받는가. `allow` 는 그대로 하고, `ask` 는 사람에게 묻고 열며, `deny` 는 오류로 답한다. 앱 서버를 호출하거나 무언가를 남기는 일은 모두 거절한다
 */
export const sharedViewAllows = (kind: HostAction["kind"]): "allow" | "ask" | "deny" => SHARED_VIEW[kind];
