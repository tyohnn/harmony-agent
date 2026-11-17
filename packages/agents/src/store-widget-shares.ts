import type { WidgetSnapshot } from "@os-playground/apps";

/**
 * Store 포트 가운데 앱 화면의 공유(2026-11-10, 3a). 공유는 세션 안의 화면 하나를 공유한 때의 복사본(`WidgetSnapshot`)이고, `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ DB 는 그 조직의 세션에서 만든 공유인지만 지킨다. 누가 공유하고 보고 거두는지는 커널(`widget-shares.ts`)이 판정한다.
 * ⚠ **세션을 삭제해도 공유는 남는다.** 공유는 복사본이라 세션을 가리키기만 하고 세션에 매이지 않는다(Postgres 도 세션에 외래 키를 걸지 않는다).
 * ⚠ 공개 링크(3b)는 공유에 딸린 스위치다. DB 에는 키의 해시만 두고, 다시 공유해도 공개는 그대로다.
 * ⚠ (세션, 화면, 만든 사람)마다 한 줄이다. 같은 사람이 같은 화면을 다시 공유하면 번호는 그대로 두고 복사본과 고친 때만 바꾼다.
 */
export interface WidgetShare
{
    readonly id: string;
    readonly sessionId: string;
    readonly toolUseId: string;
    readonly createdBy: string;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** 공개 링크를 켠 때(3b). 꺼져 있으면 없다. 링크의 키는 DB 에 두지 않고 그 해시만 둔다 */
    readonly publicSince?: string;
    readonly snapshot: WidgetSnapshot;
}

export interface NewWidgetShare
{
    readonly id: string;
    readonly sessionId: string;
    readonly toolUseId: string;
    readonly createdBy: string;
    readonly snapshot: WidgetSnapshot;
    readonly now: string;
}

/** 조직의 공유 설정 한 줄. 정한 적이 없으면 `updatedAt` · `updatedBy` 가 없다 */
export interface SharePolicyRow
{
    readonly publicLinks: boolean;
    readonly updatedBy?: string;
    readonly updatedAt?: string;
}

/** 공유 목록이 한 번에 돌려주는 줄 수(5단계). 쪽 넘김은 아직 없다 */
export const WIDGET_SHARE_LIST_MAX = 100;

export interface WidgetShareKey
{
    readonly sessionId: string;
    readonly toolUseId: string;
    readonly createdBy: string;
}

export interface WidgetShareStore
{
    /** 공유를 두거나 그 복사본을 바꾼다. 그 조직의 세션이 아니면 두지 않고 `undefined` 다 */
    saveWidgetShare(tenantId: string, share: NewWidgetShare): Promise<WidgetShare | undefined>;
    getWidgetShare(tenantId: string, shareId: string): Promise<WidgetShare | undefined>;
    /** (세션, 화면, 만든 사람)의 공유 */
    findWidgetShare(tenantId: string, key: WidgetShareKey): Promise<WidgetShare | undefined>;
    /** 그 조직의 공유. 고친 때가 늦은 것부터 `WIDGET_SHARE_LIST_MAX` 줄까지다(5단계) */
    listWidgetShares(tenantId: string): Promise<ReadonlyArray<WidgetShare>>;
    /** 삭제한 공유가 있었으면 `true` 다 */
    deleteWidgetShare(tenantId: string, shareId: string): Promise<boolean>;
    /**
     * 공개 링크를 켜거나(키의 해시) 끈다(`null`). 그 조직의 공유가 아니거나 그 해시를 이미 다른 공유가 쓰면 두지 않고 `undefined` 다.
     * 다시 켜면 해시와 켠 때를 새것으로 바꾼다
     */
    setWidgetSharePublic(tenantId: string, shareId: string, tokenHash: string | null, now: string): Promise<WidgetShare | undefined>;
    /** 공개 링크의 해시로 공유와 그 조직을 찾는다. 조직을 묻지 않는 유일한 길이다(로그인하지 않은 사람이 연다) */
    findWidgetShareByPublicHash(tokenHash: string): Promise<{ readonly tenantId: string; readonly share: WidgetShare } | undefined>;
    /** 조직의 공유 설정(7단계). 정한 적이 없으면 공개 링크를 허용한다 */
    getSharePolicy(tenantId: string): Promise<SharePolicyRow>;
    /** 조직의 공유 설정을 둔다. 공개 링크를 막으면 그 조직의 모든 공개 링크의 해시를 함께 없앤다(같은 트랜잭션 안에서) */
    setSharePolicy(tenantId: string, input: { readonly publicLinks: boolean; readonly updatedBy: string; readonly now: string }): Promise<SharePolicyRow>;
}
