"use server";

import { refresh } from "next/cache";

import { DELETE as shareDelete } from "@/app/api/shares/[id]/route";
import { DELETE as unpublishDelete, POST as publishPost } from "@/app/api/shares/[id]/public/route";
import { POST as widgetSharePost } from "@/app/api/sessions/[id]/widgets/[toolUseId]/share/route";
import { paths } from "@/lib/paths";
import { decodeShare, outcomeOf, publishedOf, shaped, UNREAD, type PublishedShare, type ShareResult, type WidgetShareView } from "@/lib/shareResult";

import { callRoute, type RouteHandler } from "./route";

/**
 * 앱 화면 공유의 바꾸기(Server Action, 2026-11-12). 공유 대화 상자의 공유 · 다시 공유 · 거두기, 공개 링크 켜기 · 끄기, 「공유한 화면」 목록의 공유 끝내기가
 * `useTransition` 안에서 호출한다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`callRoute`). 관문 · 몸의 검증 · 커널의 판정 · 오류 문구가 창구와 한 길이다.
 * ⚠ DM · 비공개 채널의 화면은 확인이 필요하다는 답(`needsConfirm`)과 조직이 공개 링크를 막았다는 답(`publicLinksOff`)을 그대로 돌려준다. 화면이 갈래를 선택한다(`lib/shareResult.ts`).
 * ⚠ 대화 상자 안의 상태는 액션의 답으로 맞추고 서버가 다시 그리지 않는다(상태가 서버가 그린 값이 아니다). 목록에서 거둘 때만 `refresh()` 한다.
 */
const shared = async <T, P>(handler: RouteHandler<P>, path: string, call: { readonly method: string; readonly params: P; readonly body?: unknown }, read: (value: unknown) => T | undefined, unread: string): Promise<ShareResult<T>> =>
{
    try
    {
        const response = await callRoute(handler, path, call);

        return shaped(outcomeOf(response.status, response.status === 204 ? null : await response.json().catch(() => null)), read, unread);
    }
    catch (error)
    {
        console.error(`[shell] 공유 창구를 서버에서 호출하다가 멈췄어요(${call.method} ${path})`, error);

        return { ok: false, error: "공유하지 못했어요. 잠시 뒤 다시 해 주세요." };
    }
};

/** 화면을 조직에 공유한다. 이미 공유했으면 복사본을 지금 모습으로 바꾼다 */
export async function shareWidgetAction(sessionId: string, toolUseId: string, confirm: boolean): Promise<ShareResult<WidgetShareView>>
{
    return shared(widgetSharePost, paths.widgetShareApi(sessionId, toolUseId), { method: "POST", params: { id: sessionId, toolUseId }, body: { confirm } }, decodeShare, UNREAD.share);
}

/**
 * 공유를 끝낸다. 목록(`listed`)에서 거두면 서버가 목록을 다시 그린다(실패해도, 그사이 다른 사람이 거뒀을 수 있다).
 */
export async function revokeShareAction(id: string, listed: boolean): Promise<ShareResult<true>>
{
    const got = await shared(shareDelete, paths.shareApi(id), { method: "DELETE", params: { id } }, () => true as const, UNREAD.state);

    if (listed)
    {
        refresh();
    }

    return got;
}

/** 공개 링크를 켠다. 키는 이 답에만 있다. 이미 켜져 있으면 새 키로 바꾼다 */
export async function publishShareAction(id: string, confirm: boolean): Promise<ShareResult<PublishedShare>>
{
    return shared(publishPost, paths.sharePublicApi(id), { method: "POST", params: { id }, body: { confirm } }, publishedOf, UNREAD.publish);
}

/** 공개 링크를 끈다 */
export async function unpublishShareAction(id: string): Promise<ShareResult<WidgetShareView>>
{
    return shared(unpublishDelete, paths.sharePublicApi(id), { method: "DELETE", params: { id } }, decodeShare, UNREAD.unpublish);
}
