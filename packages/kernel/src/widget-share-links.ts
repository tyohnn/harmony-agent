import { createHash, randomBytes } from "node:crypto";

import type { Store } from "@os-playground/agents";
import { canManageShare, publicShareView, shareNeedsConfirm, type PublicWidgetShare } from "@os-playground/apps";

import { personOf, type KernelConfig } from "./config";
import { fail, sourceOf, viewOf, type WidgetShareOutcome, type WidgetShareView } from "./widget-shares";

/**
 * 앱 화면 공유의 공개 링크(2026-11-10, 3b). 조직에 공유한 화면에 딸린 스위치이고, 켜면 링크가 있는 누구나 로그인 없이 복사본을 본다.
 *
 * ⚠ **열쇠는 켤 때 한 번만 돌려주고 장부에는 sha256 해시만 둔다**(사람이 「해시만 두기」를 고름). 잃으면 끄고 다시 켜 새 링크를 받는다. 옛 링크는 살아나지 않는다.
 * ⚠ 켜고 끄는 사람은 만든 사람과 조직 소유자다(도메인의 `canManageShare`). DM · 비공개 채널의 화면이면 켤 때도 확인을 받는다(`needs-confirm`).
 *    세션을 지워 넓이를 알 수 없으면 확인을 받는다.
 * ⚠ 공개 링크로 여는 길(`publicShare`)은 부르는 사람이 없다. 장부의 해시로 공유와 그 조직을 찾고, 만든 사람이 그 조직에 남아 있을 때만 보인다.
 *    보이는 것은 앱 이름 · 공유한 때 · 복사본뿐이다(`publicShareView`). 틀린 열쇠 · 끈 링크 · 끝낸 공유는 모두 `missing` 이고 어느 조직인지 말하지 않는다.
 */
export interface PublishedShare
{
    readonly share: WidgetShareView;
    /** 링크의 열쇠. 이 답에만 있다 */
    readonly token: string;
}

/** 열쇠의 모양. 32바이트를 base64url 로 적은 43자다 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const hashOf = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** 켜고 끌 공유. 부른 사람이 그 조직의 사람이고, 만든 사람이 조직에 남아 있으며, 켜고 끌 수 있어야 한다 */
const managed = async (shareId: string, config: KernelConfig): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    const person = personOf(config);
    const share = person === undefined ? undefined : await config.store.getWidgetShare(config.tenantId, shareId);
    const view = share === undefined ? undefined : await viewOf(share, config);

    if (person === undefined || view === undefined)
    {
        return fail("missing");
    }

    return canManageShare(view, { userId: person.userId, owner: config.principal.kind === "person" && config.principal.role === "owner" }) ? { ok: true, value: view } : fail("forbidden");
};

/** 공유를 공개한다. 이미 켜져 있으면 새 열쇠로 바꾼다(옛 링크는 404 다) */
export const publishShare = async (shareId: string, input: { readonly confirm: boolean }, config: KernelConfig, now: Date = new Date()): Promise<WidgetShareOutcome<PublishedShare>> =>
{
    const found = await managed(shareId, config);

    if (!found.ok)
    {
        return found;
    }

    const source = await sourceOf(found.value.sessionId, config);

    if ((source === undefined || shareNeedsConfirm(source)) && !input.confirm)
    {
        return fail("needs-confirm");
    }

    const token = randomBytes(32).toString("base64url");
    const saved = await config.store.setWidgetSharePublic(config.tenantId, shareId, hashOf(token), now.toISOString());

    return saved === undefined ? fail("missing") : { ok: true, value: { share: { ...saved, createdByName: found.value.createdByName }, token } };
};

/** 공개를 끈다. 그 링크는 곧바로 404 다 */
export const unpublishShare = async (shareId: string, config: KernelConfig, now: Date = new Date()): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    const found = await managed(shareId, config);

    if (!found.ok)
    {
        return found;
    }

    const saved = await config.store.setWidgetSharePublic(config.tenantId, shareId, null, now.toISOString());

    return saved === undefined ? fail("missing") : { ok: true, value: { ...saved, createdByName: found.value.createdByName } };
};

/**
 * 공개 링크로 연 화면. 로그인하지 않은 사람이 열므로 설정 없이 장부만 받는다. 장부만 읽고 앱 서버를 부르지 않는다
 */
export const publicShare = async (token: string, store: Store): Promise<WidgetShareOutcome<PublicWidgetShare>> =>
{
    const found = TOKEN.test(token) ? await store.findWidgetShareByPublicHash(hashOf(token)) : undefined;
    const member = found === undefined ? undefined : (await store.listMembers(found.tenantId)).find((each) => each.userId === found.share.createdBy);

    return found === undefined || member === undefined ? fail("missing") : { ok: true, value: publicShareView(found.share) };
};
