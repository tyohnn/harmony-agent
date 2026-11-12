import { Option, Schema } from "effect";

import { WidgetSnapshotSchema } from "@os-playground/apps";

import { sandboxOf, type WidgetSandbox } from "./appsApi";
import { paths } from "./paths";
import { decodeShare, outcomeOf, shaped, UNREAD, type ShareResult, type WidgetShareView } from "./shareResult";

export type { ShareResult, WidgetShareView } from "./shareResult";

/**
 * 앱 화면 공유를 브라우저에서 읽는 길(2026-11-10, 3a). 답은 Effect Schema 로 읽고, 실패의 글 · 확인 갈래는 `shareResult.ts` 가 읽는다.
 *
 * ⚠ 공유 · 공개 링크 · 공유 끝내기와 목록은 서버가 한다(`(app)/_lib/shareActions.ts` · `(app)/drive/_lib/loadShares.ts`, 2026-11-12). 여기에는 화면을 연 뒤 읽는 것만 남는다.
 */
const PublicShare = Schema.Struct({ appName: Schema.String, sharedAt: Schema.String, snapshot: WidgetSnapshotSchema });

export type PublicShareView = typeof PublicShare.Type;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const call = async (url: string, init?: RequestInit): Promise<ShareResult<unknown>> =>
{
    try
    {
        const response = await fetch(url, init);

        return outcomeOf(response.status, response.status === 204 ? null : await response.json().catch(() => null));
    }
    catch
    {
        return { ok: false, error: "공유하지 못했어요. 인터넷 연결을 확인해 주세요." };
    }
};

/** 부른 사람이 그 화면을 공유했으면 그 공유. 없으면 `null` 이다 */
export const myShare = async (sessionId: string, toolUseId: string): Promise<ShareResult<WidgetShareView | null>> =>
    shaped(await call(paths.widgetShareApi(sessionId, toolUseId)), (value) => (isRecord(value) && value.share === null ? null : isRecord(value) ? decodeShare(value.share) : undefined), UNREAD.state);

/** 공유한 화면 하나와 그 화면을 띄울 샌드박스 프록시 주소 */
export const openShare = async (id: string): Promise<ShareResult<{ readonly share: WidgetShareView; readonly sandbox: WidgetSandbox }>> =>
    shaped(await call(paths.shareApi(id)), (value) =>
    {
        const share = isRecord(value) ? decodeShare(value.share) : undefined;
        const sandbox = isRecord(value) ? sandboxOf(value.sandbox) : undefined;

        return share === undefined || sandbox === undefined ? undefined : { share, sandbox };
    }, UNREAD.open);

/** 공개 링크로 연 화면과 그 화면을 띄울 샌드박스 프록시 주소. 로그인 없이 부른다 */
export const openPublicShare = async (token: string): Promise<ShareResult<{ readonly share: PublicShareView; readonly sandbox: WidgetSandbox }>> =>
    shaped(await call(paths.publicShareApi(token)), (value) =>
    {
        const share = isRecord(value) ? Option.getOrUndefined(Schema.decodeUnknownOption(PublicShare)(value.share)) : undefined;
        const sandbox = isRecord(value) ? sandboxOf(value.sandbox) : undefined;

        return share === undefined || sandbox === undefined ? undefined : { share, sandbox };
    }, UNREAD.open);
