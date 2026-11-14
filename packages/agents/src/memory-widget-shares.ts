import type { LedgerState } from "./ledger";
import { WIDGET_SHARE_LIST_MAX, type WidgetShare, type WidgetShareStore } from "./store-widget-shares";

/** 메모리 DB 의 조직 공유 설정(7단계) */
export interface StoredSharePolicy
{
    readonly publicLinks: boolean;
    readonly updatedBy: string;
    readonly updatedAt: string;
}

/**
 * 메모리 DB 의 화면 공유. 공유마다 조직 번호를 함께 든다.
 *
 * ⚠ 그 조직의 세션이 아니면 두지 않는다. 세션을 삭제해도 공유는 삭제하지 않는다(복사본이다).
 * ⚠ 조직이 공개 링크를 막았으면 켜지 않는다. 설정과 켜기가 같은 DB 안에서 판정되어 막는 사이에 켠 링크가 남지 않는다.
 */
export interface StoredWidgetShare
{
    readonly tenantId: string;
    readonly share: WidgetShare;
    /** 공개 링크의 키 해시(3b). 꺼져 있으면 없다 */
    readonly publicHash?: string;
}

const copy = (share: WidgetShare): WidgetShare => structuredClone(share);

/** 공개 칸을 뺀 공유. 칸이 늘어도 그대로 옮긴다 */
const closed = (share: WidgetShare): WidgetShare =>
{
    const next: { -readonly [K in keyof WidgetShare]: WidgetShare[K] } = { ...share };

    delete next.publicSince;

    return next;
};

export const memoryWidgetShares = (state: LedgerState, save: () => void): WidgetShareStore =>
{
    const mine = (tenantId: string, shareId: string): WidgetShare | undefined =>
    {
        const stored = state.widgetShares[shareId];

        return stored?.tenantId === tenantId ? stored.share : undefined;
    };

    const findIn = (tenantId: string, key: { readonly sessionId: string; readonly toolUseId: string; readonly createdBy: string }): WidgetShare | undefined =>
        Object.values(state.widgetShares).find((stored) =>
            stored.tenantId === tenantId && stored.share.sessionId === key.sessionId && stored.share.toolUseId === key.toolUseId && stored.share.createdBy === key.createdBy)?.share;

    return {
        saveWidgetShare: async (tenantId, input) =>
        {
            if (state.sessions[input.sessionId]?.tenantId !== tenantId)
            {
                return undefined;
            }

            const before = findIn(tenantId, input);
            const share: WidgetShare = before === undefined
                ? { id: input.id, sessionId: input.sessionId, toolUseId: input.toolUseId, createdBy: input.createdBy, createdAt: input.now, updatedAt: input.now, snapshot: input.snapshot }
                : { ...before, updatedAt: input.now, snapshot: input.snapshot };

            const publicHash = state.widgetShares[share.id]?.publicHash;

            state.widgetShares[share.id] = { tenantId, share, ...(publicHash === undefined ? {} : { publicHash }) };
            save();

            return copy(share);
        },
        getWidgetShare: async (tenantId, shareId) =>
        {
            const found = mine(tenantId, shareId);

            return found === undefined ? undefined : copy(found);
        },
        findWidgetShare: async (tenantId, key) =>
        {
            const found = findIn(tenantId, key);

            return found === undefined ? undefined : copy(found);
        },
        listWidgetShares: async (tenantId) =>
            Object.values(state.widgetShares)
                .filter((stored) => stored.tenantId === tenantId)
                .map((stored) => stored.share)
                .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
                .slice(0, WIDGET_SHARE_LIST_MAX)
                .map(copy),
        deleteWidgetShare: async (tenantId, shareId) =>
        {
            if (mine(tenantId, shareId) === undefined)
            {
                return false;
            }

            delete state.widgetShares[shareId];
            save();

            return true;
        },
        setWidgetSharePublic: async (tenantId, shareId, tokenHash, now) =>
        {
            const found = mine(tenantId, shareId);
            const taken = tokenHash === "" || (tokenHash !== null && Object.values(state.widgetShares).some((stored) => stored.publicHash === tokenHash && stored.share.id !== shareId));
            const blocked = tokenHash !== null && state.widgetSharePolicies?.[tenantId]?.publicLinks === false;

            if (found === undefined || taken || blocked)
            {
                return undefined;
            }

            const rest = closed(found);
            const share: WidgetShare = tokenHash === null ? rest : { ...rest, publicSince: now };

            state.widgetShares[shareId] = { tenantId, share, ...(tokenHash === null ? {} : { publicHash: tokenHash }) };
            save();

            return copy(share);
        },
        getSharePolicy: async (tenantId) =>
        {
            const stored = state.widgetSharePolicies?.[tenantId];

            return stored === undefined ? { publicLinks: true } : { ...stored };
        },
        setSharePolicy: async (tenantId, input) =>
        {
            const stored: StoredSharePolicy = { publicLinks: input.publicLinks, updatedBy: input.updatedBy, updatedAt: input.now };

            state.widgetSharePolicies = { ...(state.widgetSharePolicies ?? {}), [tenantId]: stored };

            if (!input.publicLinks)
            {
                for (const [id, each] of Object.entries(state.widgetShares))
                {
                    if (each.tenantId === tenantId && each.publicHash !== undefined)
                    {
                        state.widgetShares[id] = { tenantId, share: closed(each.share) };
                    }
                }
            }

            save();

            return { ...stored };
        },
        findWidgetShareByPublicHash: async (tokenHash) =>
        {
            const stored = tokenHash === "" ? undefined : Object.values(state.widgetShares).find((candidate) => candidate.publicHash === tokenHash);

            return stored === undefined ? undefined : { tenantId: stored.tenantId, share: copy(stored.share) };
        },
    };
};
