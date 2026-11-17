import { Option, Schema } from "effect";

import { WidgetSnapshotSchema } from "@os-playground/apps";

import type { WidgetSandbox } from "./appsApi";

/**
 * 앱 화면 공유의 창구 답을 읽는 순수한 규칙(2026-11-10, 3a). 브라우저의 읽기(`sharesApi.ts`)와 서버의 읽기 · Server Action(`(app)/_lib/shareActions.ts`)이 함께 쓴다.
 *
 * ⚠ 실패하면 창구의 해요체 문구를 그대로 돌려준다. DM · 비공개 채널의 화면은 확인이 필요하다는 답(`needsConfirm`)이, 조직이 공개 링크를 막았다는 답(`publicLinksOff`)이 따로 온다.
 * ⚠ 공유한 화면의 복사본은 도메인의 Schema(`WidgetSnapshotSchema`)로 읽는다. 프레임(HTML)과 결과는 앱이 정한 값이라 화면에는 샌드박스 프록시 안에서만 넘긴다.
 * ⚠ 클라이언트 모듈(`"use client"`)의 값을 서버가 읽을 수 없어 이 모듈에 둔다.
 */
export const Share = Schema.Struct({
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

export const SharedRow = Schema.Struct({
    id: Schema.String,
    appName: Schema.String,
    createdByName: Schema.String,
    updatedAt: Schema.String,
    public: Schema.Boolean,
    canManage: Schema.Boolean,
    sessionId: Schema.optionalKey(Schema.String),
});

export type SharedRowView = typeof SharedRow.Type;

export const Published = Schema.Struct({ share: Share, token: Schema.String });

export type PublishedShare = typeof Published.Type;

export type ShareResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string; readonly needsConfirm?: true; readonly publicLinksOff?: true };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

/** 창구의 답을 읽지 못했을 때 위치마다 세우는 문구 */
export const UNREAD = {
    state: "공유 정보를 불러오지 못했어요. 새로고침해 주세요.",
    share: "공유했는지 확인하지 못했어요. 새로고침해 주세요.",
    open: "공유한 화면을 열지 못했어요. 새로고침해 주세요.",
    publish: "공개 링크를 켜지 못했어요. 새로고침한 뒤 다시 해 주세요.",
    unpublish: "공개 링크를 끄지 못했어요. 새로고침한 뒤 다시 해 주세요.",
    list: "공유한 화면을 불러오지 못했어요. 새로고침해 주세요.",
} as const;

export const decodeShare = (value: unknown): WidgetShareView | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(Share)(value));

/** 창구의 답(상태 · 몸)을 값이 아직 읽히지 않은 종류로 읽는다. 실패의 `reason` 이 확인 · 공개 링크 막힘을 구분한다 */
export const outcomeOf = (status: number, body: unknown): ShareResult<unknown> =>
{
    if (status >= 200 && status < 300)
    {
        return { ok: true, value: body };
    }

    const error = isRecord(body) && typeof body.error === "string" ? body.error : "공유하지 못했어요. 잠시 뒤 다시 공유해 주세요.";
    const reason = isRecord(body) ? body.reason : undefined;

    return { ok: false, error, ...(reason === "needs-confirm" ? { needsConfirm: true as const } : reason === "public-links-off" ? { publicLinksOff: true as const } : {}) };
};

/** 성공한 답의 값을 읽는다. 모양이 다르면 `unread` 의 문구로 실패한다 */
export const shaped = <T>(got: ShareResult<unknown>, read: (value: unknown) => T | undefined, unread: string): ShareResult<T> =>
{
    if (!got.ok)
    {
        return got;
    }

    const value = read(got.value);

    return value === undefined ? { ok: false, error: unread } : { ok: true, value };
};

export const sharedRowsOf = (value: unknown): ReadonlyArray<SharedRowView> | undefined =>
    (isRecord(value) ? Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Array(SharedRow))(value.shares)) : undefined);

export const publishedOf = (value: unknown): PublishedShare | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(Published)(value));

/** 공유한 화면 하나를 열 때 창구가 담는 샌드박스 프록시. `sandboxOf`(`appsApi.ts`, 클라이언트 모듈)와 같은 모양으로 읽는다 */
const Sandbox = Schema.Struct({
    url: Schema.String,
    origin: Schema.String,
    allow: Schema.String,
    permissions: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    prefersBorder: Schema.optionalKey(Schema.Boolean),
});

const Opened = Schema.Struct({ share: Share, sandbox: Sandbox });

export interface SharedOpening
{
    readonly share: WidgetShareView;
    readonly sandbox: WidgetSandbox;
}

/** `GET /api/shares/:id` 의 답을 읽는다. 서버의 읽기(`app/(app)/shared/_lib/loadShared.ts`)가 쓴다. 모양이 다르면 `undefined` 다 */
export const sharedOpeningOf = (value: unknown): SharedOpening | undefined =>
{
    const opened = Option.getOrUndefined(Schema.decodeUnknownOption(Opened)(value));

    if (opened === undefined)
    {
        return undefined;
    }

    const { permissions, prefersBorder, ...rest } = opened.sandbox;

    return {
        share: opened.share,
        sandbox: { ...rest, permissions: Object.fromEntries(Object.keys(permissions ?? {}).map((key) => [key, {}])), ...(prefersBorder === undefined ? {} : { prefersBorder }) },
    };
};
