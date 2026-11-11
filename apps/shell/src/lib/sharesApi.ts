import { Option, Schema } from "effect";

import { WidgetSnapshotSchema } from "@os-playground/apps";

import { sandboxOf, type WidgetSandbox } from "./appsApi";
import { paths } from "./paths";

/**
 * 앱 화면 공유의 창구를 부르는 길(2026-11-10, 3a). 답은 Effect Schema 로 읽는다.
 *
 * ⚠ 실패하면 창구의 해요체 글을 그대로 돌려준다. DM · 비공개 채널의 화면은 확인이 필요하다는 답(`needsConfirm`)이, 조직이 공개 링크를 막았다는 답(`publicLinksOff`)이 따로 온다.
 * ⚠ 공유한 화면의 복사본은 도메인의 Schema(`WidgetSnapshotSchema`)로 읽는다. 틀(HTML)과 결과는 앱이 정한 값이라 화면에는 샌드박스 프록시 안에서만 넘긴다.
 */
const Share = Schema.Struct({
    id: Schema.String,
    sessionId: Schema.String,
    toolUseId: Schema.String,
    createdBy: Schema.String,
    createdByName: Schema.String,
    createdAt: Schema.String,
    updatedAt: Schema.String,
    publicSince: Schema.optionalKey(Schema.String),
    snapshot: WidgetSnapshotSchema,
});

export type WidgetShareView = typeof Share.Type;

const SharedRow = Schema.Struct({
    id: Schema.String,
    appName: Schema.String,
    createdByName: Schema.String,
    updatedAt: Schema.String,
    public: Schema.Boolean,
    canManage: Schema.Boolean,
    sessionId: Schema.optionalKey(Schema.String),
});

export type SharedRowView = typeof SharedRow.Type;

const Published = Schema.Struct({ share: Share, token: Schema.String });

export type PublishedShare = typeof Published.Type;

const PublicShare = Schema.Struct({ appName: Schema.String, sharedAt: Schema.String, snapshot: WidgetSnapshotSchema });

export type PublicShareView = typeof PublicShare.Type;

export type ShareResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string; readonly needsConfirm?: true; readonly publicLinksOff?: true };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 창구의 답을 읽지 못했을 때 자리마다 세우는 글 */
const UNREAD = {
    state: "공유 정보를 불러오지 못했어요. 새로고침해 주세요.",
    share: "공유했는지 확인하지 못했어요. 새로고침해 주세요.",
    open: "공유한 화면을 열지 못했어요. 새로고침해 주세요.",
    publish: "공개 링크를 켜지 못했어요. 새로고침한 뒤 다시 해 주세요.",
    unpublish: "공개 링크를 끄지 못했어요. 새로고침한 뒤 다시 해 주세요.",
    list: "공유한 화면을 불러오지 못했어요. 새로고침해 주세요.",
} as const;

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

        const error = isRecord(body) && typeof body.error === "string" ? body.error : "공유하지 못했어요. 잠시 뒤 다시 공유해 주세요.";

        const reason = isRecord(body) ? body.reason : undefined;

        return { ok: false, error, ...(reason === "needs-confirm" ? { needsConfirm: true as const } : reason === "public-links-off" ? { publicLinksOff: true as const } : {}) };
    }
    catch
    {
        return { ok: false, error: "공유하지 못했어요. 인터넷 연결을 확인해 주세요." };
    }
};

const shaped = <T>(got: ShareResult<unknown>, read: (value: unknown) => T | undefined, unread: string): ShareResult<T> =>
{
    if (!got.ok)
    {
        return got;
    }

    const value = read(got.value);

    return value === undefined ? { ok: false, error: unread } : { ok: true, value };
};

/** 부른 사람이 그 화면을 공유했으면 그 공유. 없으면 `null` 이다 */
export const myShare = async (sessionId: string, toolUseId: string): Promise<ShareResult<WidgetShareView | null>> =>
    shaped(await call(paths.widgetShareApi(sessionId, toolUseId)), (value) => (isRecord(value) && value.share === null ? null : isRecord(value) ? decodeShare(value.share) : undefined), UNREAD.state);

/** 화면을 조직에 공유한다. 이미 공유했으면 복사본을 지금 모습으로 바꾼다 */
export const shareWidget = async (sessionId: string, toolUseId: string, confirm: boolean): Promise<ShareResult<WidgetShareView>> =>
    shaped(await call(paths.widgetShareApi(sessionId, toolUseId), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm }) }), decodeShare, UNREAD.share);

/** 공유한 화면 하나와 그 화면을 띄울 샌드박스 프록시 주소 */
export const openShare = async (id: string): Promise<ShareResult<{ readonly share: WidgetShareView; readonly sandbox: WidgetSandbox }>> =>
    shaped(await call(paths.shareApi(id)), (value) =>
    {
        const share = isRecord(value) ? decodeShare(value.share) : undefined;
        const sandbox = isRecord(value) ? sandboxOf(value.sandbox) : undefined;

        return share === undefined || sandbox === undefined ? undefined : { share, sandbox };
    }, UNREAD.open);

/** 공유를 끝낸다 */
export const revokeShare = async (id: string): Promise<ShareResult<true>> => shaped(await call(paths.shareApi(id), { method: "DELETE" }), () => true, UNREAD.state);

/** 공개 링크를 켠다(3b). 열쇠는 이 답에만 있다. 이미 켜져 있으면 새 열쇠로 바꾼다 */
export const publishShare = async (id: string, confirm: boolean): Promise<ShareResult<PublishedShare>> =>
    shaped(
        await call(paths.sharePublicApi(id), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm }) }),
        (value) => Option.getOrUndefined(Schema.decodeUnknownOption(Published)(value)),
        UNREAD.publish,
    );

/** 공개 링크를 끈다 */
export const unpublishShare = async (id: string): Promise<ShareResult<WidgetShareView>> => shaped(await call(paths.sharePublicApi(id), { method: "DELETE" }), decodeShare, UNREAD.unpublish);

/** 공개 링크로 연 화면과 그 화면을 띄울 샌드박스 프록시 주소. 로그인 없이 부른다 */
export const openPublicShare = async (token: string): Promise<ShareResult<{ readonly share: PublicShareView; readonly sandbox: WidgetSandbox }>> =>
    shaped(await call(paths.publicShareApi(token)), (value) =>
    {
        const share = isRecord(value) ? Option.getOrUndefined(Schema.decodeUnknownOption(PublicShare)(value.share)) : undefined;
        const sandbox = isRecord(value) ? sandboxOf(value.sandbox) : undefined;

        return share === undefined || sandbox === undefined ? undefined : { share, sandbox };
    }, UNREAD.open);

/** 조직의 공유 목록(5단계). 고친 때가 늦은 것부터다 */
export const listShares = async (): Promise<ShareResult<ReadonlyArray<SharedRowView>>> =>
    shaped(await call(paths.sharesApi()), (value) => (isRecord(value) ? Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Array(SharedRow))(value.shares)) : undefined), UNREAD.list);

