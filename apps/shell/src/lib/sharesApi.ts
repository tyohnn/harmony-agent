import { Option, Schema } from "effect";

import { sandboxOf, type WidgetSandbox } from "./appsApi";
import { paths } from "./paths";

/**
 * 앱 화면 공유의 창구를 부르는 길(2026-11-10, 3a). 답은 Effect Schema 로 읽는다.
 *
 * ⚠ 실패하면 창구의 해요체 글을 그대로 돌려준다. DM · 비공개 채널의 화면은 확인이 필요하다는 답(`needsConfirm`)이 따로 온다.
 * ⚠ 공유한 화면의 틀(HTML)과 결과는 앱이 정한 값이라 뼈대만 확인하고, 화면에는 샌드박스 프록시 안에서만 넘긴다.
 */
const Snapshot = Schema.Struct({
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

const Share = Schema.Struct({
    id: Schema.String,
    sessionId: Schema.String,
    toolUseId: Schema.String,
    createdBy: Schema.String,
    createdByName: Schema.String,
    createdAt: Schema.String,
    updatedAt: Schema.String,
    snapshot: Snapshot,
});

export type WidgetShareView = typeof Share.Type;

export type ShareResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string; readonly needsConfirm?: true };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const decodeShare = (value: unknown): WidgetShareView | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(Share)(value));

const call = async (url: string, init?: RequestInit): Promise<ShareResult<unknown>> =>
{
    try
    {
        const response = await fetch(url, init);
        const body: unknown = response.status === 204 ? null : await response.json().catch(() => null);

        if (response.ok)
        {
            return { ok: true, value: body };
        }

        const error = isRecord(body) && typeof body.error === "string" ? body.error : "공유하지 못했어요. 잠시 뒤 다시 해 주세요.";

        return { ok: false, error, ...(isRecord(body) && body.reason === "needs-confirm" ? { needsConfirm: true as const } : {}) };
    }
    catch
    {
        return { ok: false, error: "공유하지 못했어요. 연결을 확인해 주세요." };
    }
};

const shaped = <T>(got: ShareResult<unknown>, read: (value: unknown) => T | undefined): ShareResult<T> =>
{
    if (!got.ok)
    {
        return got;
    }

    const value = read(got.value);

    return value === undefined ? { ok: false, error: "공유한 화면을 읽지 못했어요." } : { ok: true, value };
};

/** 부른 사람이 그 화면을 공유했으면 그 공유. 없으면 `null` 이다 */
export const myShare = async (sessionId: string, toolUseId: string): Promise<ShareResult<WidgetShareView | null>> =>
    shaped(await call(paths.widgetShareApi(sessionId, toolUseId)), (value) => (isRecord(value) && value.share === null ? null : isRecord(value) ? decodeShare(value.share) : undefined));

/** 화면을 조직에 공유한다. 이미 공유했으면 복사본을 지금 모습으로 바꾼다 */
export const shareWidget = async (sessionId: string, toolUseId: string, confirm: boolean): Promise<ShareResult<WidgetShareView>> =>
    shaped(await call(paths.widgetShareApi(sessionId, toolUseId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm }) }), decodeShare);

/** 공유한 화면 하나와 그 화면을 띄울 샌드박스 프록시 주소 */
export const openShare = async (id: string): Promise<ShareResult<{ readonly share: WidgetShareView; readonly sandbox: WidgetSandbox }>> =>
    shaped(await call(paths.shareApi(id)), (value) =>
    {
        const share = isRecord(value) ? decodeShare(value.share) : undefined;
        const sandbox = isRecord(value) ? sandboxOf(value.sandbox) : undefined;

        return share === undefined || sandbox === undefined ? undefined : { share, sandbox };
    });

/** 공유를 거둔다 */
export const revokeShare = async (id: string): Promise<ShareResult<true>> => shaped(await call(paths.shareApi(id), { method: "DELETE" }), () => true);
