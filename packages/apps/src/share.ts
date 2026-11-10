import type { HostAction } from "./bridge";

/**
 * 앱 화면의 공유(2026-11-10, 3a). 사람이 대화 안의 화면 하나를 조직에 공유하면 그때의 화면을 복사해 두고, 링크를 연 사람은 그 복사본을 보기만 한다.
 *
 * ⚠ **공유는 복사본이다.** 도구의 입력 · 결과 · 화면 상태 · 틀의 HTML 을 공유한 때 그대로 둔다. 원래 세션이 이어지거나 지워져도, 앱을 지워도 공유한 모습은
 *    그대로이고, 공유한 화면을 열 때 앱 서버를 부르지 않는다.
 * ⚠ **공유한 화면은 보기만 한다**(`sharedViewAllows`). 도구 부르기 · 상태 저장 · 말 보내기 · 파일 올리기 · 표시 방식 바꾸기는 거절하고 바깥 링크만 묻고 연다.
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

/** 화면의 틀. 앱 서버의 `resources/read` 가 준 HTML 과 그 `_meta` 다 */
export interface SnapshotResource
{
    readonly html: string;
    readonly mimeType?: string;
    readonly meta?: unknown;
}

/** 공유한 때의 화면 하나 */
export interface WidgetSnapshot
{
    readonly appId: string;
    readonly appName: string;
    readonly tool: string;
    readonly resourceUri: string;
    readonly flavor: "mcp-app" | "openai";
    readonly input: Readonly<Record<string, unknown>>;
    readonly result: unknown;
    readonly toolMeta?: unknown;
    readonly state?: unknown;
    readonly resource: SnapshotResource;
}

/** 복사본의 상한(UTF-8 로 적은 JSON 의 바이트). 공유 표가 앱 결과의 창고가 되지 않게 한다 */
export const SNAPSHOT_MAX = 1_000_000;

export type SnapshotOutcome = { readonly ok: true; readonly snapshot: WidgetSnapshot } | { readonly ok: false; readonly reason: "too-large" };

/** 공유할 복사본을 짓는다. 상한을 넘으면 짓지 않는다 */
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
        resource,
    };

    return new TextEncoder().encode(JSON.stringify(snapshot)).length > SNAPSHOT_MAX ? { ok: false, reason: "too-large" } : { ok: true, snapshot };
};

/** 화면이 뜬 세션의 넓이. 조직 전체(배포의 조직 세션) · 공개 채널 · 비공개 채널 · 한 사람(DM) 가운데 하나다 */
export type ShareSource = "org" | "public-channel" | "private-channel" | "person";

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
 * 공유한 화면이 청한 일을 받는가. `allow` 는 그대로 하고, `ask` 는 사람에게 묻고 열며, `deny` 는 오류로 답한다. 앱 서버를 부르거나 무언가를 남기는 일은 모두 거절한다
 */
export const sharedViewAllows = (kind: HostAction["kind"]): "allow" | "ask" | "deny" => SHARED_VIEW[kind];
