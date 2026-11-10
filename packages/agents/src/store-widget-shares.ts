import type { WidgetSnapshot } from "@os-playground/apps";

/**
 * 장부의 포트 가운데 앱 화면의 공유(2026-11-10, 3a). 공유는 세션 안의 화면 하나를 공유한 때의 복사본(`WidgetSnapshot`)이고, `Store` 가 이 포트를 함께 든다.
 *
 * ⚠ 장부는 그 조직의 세션에서 만든 공유인지만 지킨다. 누가 공유하고 보고 거두는지는 커널(`widget-shares.ts`)이 판정한다.
 * ⚠ **세션을 지워도 공유는 남는다.** 공유는 복사본이라 세션을 가리키기만 하고 세션에 매이지 않는다(Postgres 도 세션에 외래 키를 걸지 않는다).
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
    /** 지운 공유가 있었으면 `true` 다 */
    deleteWidgetShare(tenantId: string, shareId: string): Promise<boolean>;
}
