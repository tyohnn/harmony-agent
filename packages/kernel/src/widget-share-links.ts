import { createHash, randomBytes } from "node:crypto";

import type { Store } from "@os-playground/agents";
import { canManageShare, canSetSharePolicy, publicShareView, publishVerdict, shareNeedsConfirm, type PublicWidgetShare, type SharePolicy } from "@os-playground/apps";

import { personOf, type KernelConfig } from "./config";
import { creatorOf, fail, sourceOf, viewOf, type WidgetShareOutcome, type WidgetShareView } from "./widget-shares";

/**
 * 앱 화면 공유의 공개 링크(2026-11-10, 3b). 조직에 공유한 화면에 딸린 스위치이고, 켜면 링크가 있는 누구나 로그인 없이 복사본을 본다.
 *
 * ⚠ **키는 켤 때 한 번만 돌려주고 DB 에는 sha256 해시만 둔다**(사람이 「해시만 두기」를 고름). 잃으면 끄고 다시 켜 새 링크를 받는다. 옛 링크는 살아나지 않는다.
 * ⚠ 켜고 끄는 사람은 만든 사람과 조직 소유자다(도메인의 `canManageShare`). DM · 비공개 채널의 화면이면 켤 때도 확인을 받는다(`needs-confirm`).
 *    세션을 삭제해 넓이를 알 수 없으면 확인을 받는다.
 * ⚠ 공개 링크로 여는 길(`publicShare`)은 호출하는 사람이 없다. DB 의 해시로 공유와 그 조직을 찾고, 만든 사람이 그 조직에 남아 있을 때만 보인다.
 *    보이는 것은 앱 이름 · 공유한 때 · 복사본뿐이다(`publicShareView`). 틀린 키 · 끈 링크 · 끝낸 공유는 모두 `missing` 이고 어느 조직인지 말하지 않는다.
 * ⚠ 조직 소유자는 공개 링크를 막을 수 있다(2026-11-11, 7단계, `sharePolicy` · `setSharePolicy`). 막으면 DB 가 그 조직의 해시를 모두 걷고,
 *    켜기는 누구든 `public-links-off` 다. 다시 허용해도 옛 링크는 살아나지 않는다. 여는 길도 설정을 한 번 더 본다.
 */
export interface PublishedShare
{
    readonly share: WidgetShareView;
    /** 링크의 키. 이 답에만 있다 */
    readonly token: string;
}

/** 키의 모양. 32바이트를 base64url 로 적은 43자다 */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const hashOf = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** 조직의 공유 설정과 호출한 사람이 바꿀 수 있는지 */
export interface SharePolicyView extends SharePolicy
{
    readonly canChange: boolean;
}

const isOwner = (config: KernelConfig): boolean => config.principal.kind === "person" && config.principal.role === "owner";

/** 켜고 끌 공유. 호출한 사람이 그 조직의 사람이고, 만든 사람이 조직에 남아 있으며, 켜고 끌 수 있어야 한다(`allowed` 가 판정한다) */
const managed = async (
    shareId: string,
    config: KernelConfig,
    allowed: (view: WidgetShareView, viewer: { readonly userId: string; readonly owner: boolean }) => "ok" | "forbidden" | "public-links-off" = (view, viewer) => (canManageShare(view, viewer) ? "ok" : "forbidden"),
): Promise<WidgetShareOutcome<WidgetShareView>> =>
{
    const person = personOf(config);
    const share = person === undefined ? undefined : await config.store.getWidgetShare(config.tenantId, shareId);
    const view = share === undefined ? undefined : await viewOf(share, config);

    if (person === undefined || view === undefined)
    {
        return fail("missing");
    }

    const verdict = allowed(view, { userId: person.userId, owner: isOwner(config) });

    return verdict === "ok" ? { ok: true, value: view } : fail(verdict);
};

/** 공유를 공개한다. 이미 켜져 있으면 새 키로 바꾼다(옛 링크는 404 다). 조직이 막았으면 누구든 `public-links-off` 다 */
export const publishShare = async (shareId: string, input: { readonly confirm: boolean }, config: KernelConfig, now: Date = new Date()): Promise<WidgetShareOutcome<PublishedShare>> =>
{
    const policy = await config.store.getSharePolicy(config.tenantId);
    const found = await managed(shareId, config, (view, viewer) => publishVerdict(view, viewer, policy));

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
 * 공개 링크로 연 화면. 로그인하지 않은 사람이 열므로 설정 없이 DB 만 받는다. DB 만 읽고 앱 서버를 호출하지 않는다
 */
export const publicShare = async (token: string, store: Store): Promise<WidgetShareOutcome<PublicWidgetShare>> =>
{
    const found = TOKEN.test(token) ? await store.findWidgetShareByPublicHash(hashOf(token)) : undefined;
    const member = found === undefined ? undefined : await creatorOf(store, found.tenantId, found.share);
    // 막을 때 해시를 걷으므로 여기 닿지 않는다. DB 가 어긋나도 막은 조직의 화면은 열지 않는다
    const open = found !== undefined && (await store.getSharePolicy(found.tenantId)).publicLinks;

    return found === undefined || member === undefined || !open ? fail("missing") : { ok: true, value: publicShareView(found.share) };
};

/** 조직의 공유 설정. 그 조직의 사람이면 누구나 읽고, 바꿀 수 있는지는 소유자만이다 */
export const sharePolicy = async (config: KernelConfig): Promise<WidgetShareOutcome<SharePolicyView>> =>
{
    if (personOf(config) === undefined)
    {
        return fail("missing");
    }

    const { publicLinks } = await config.store.getSharePolicy(config.tenantId);

    return { ok: true, value: { publicLinks, canChange: canSetSharePolicy({ owner: isOwner(config) }) } };
};

/** 조직의 공유 설정을 바꾼다. 소유자만이고, 막으면 그 조직의 모든 공개 링크가 그 자리에서 404 다 */
export const setSharePolicy = async (input: SharePolicy, config: KernelConfig, now: Date = new Date()): Promise<WidgetShareOutcome<SharePolicyView>> =>
{
    const person = personOf(config);

    if (person === undefined)
    {
        return fail("missing");
    }

    if (!canSetSharePolicy({ owner: isOwner(config) }))
    {
        return fail("forbidden");
    }

    const saved = await config.store.setSharePolicy(config.tenantId, { publicLinks: input.publicLinks, updatedBy: person.userId, now: now.toISOString() });

    return { ok: true, value: { publicLinks: saved.publicLinks, canChange: true } };
};
