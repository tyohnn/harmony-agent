import { hasUnmarketedVersion, pendingMarketVersion, type MarketCategory, type MarketReview, type UnlistedApp } from "@os-playground/agents";

/**
 * 에이전트 마켓플레이스가 화면에 세우는 것(2026-11-23, `docs/decisions/2026-11-23-에이전트-마켓플레이스는-심사를-거치고-스토어-앱만-쓴다.md`). 판정은 도메인의
 * `agent-market.ts` 이고, 여기서는 화면의 단추 · 배지 · 글을 고른다. 글은 `ux-writing` 을 따른다.
 *
 * ⚠ 코드의 「거두기」는 화면에서 「마켓플레이스에서 내리기」다. 심사 상태는 배지 하나로 보인다(`marketBadge`).
 */
export const MARKET_CATEGORY_LABELS: Readonly<Record<MarketCategory, string>> = {
    engineering: "개발",
    docs: "문서",
    operations: "운영",
    research: "리서치",
};

/** 내 에이전트 정의의 마켓 게시본. 화면이 받는 칸만이다(`GET /api/agents/[id]` 의 `market`) */
export interface OwnMarket
{
    readonly id: string;
    readonly version?: number;
    readonly latestVersion: number;
    readonly latestReview: MarketReview;
    readonly rejectReason?: string;
    readonly withdrawn: boolean;
    readonly categories: ReadonlyArray<MarketCategory>;
}

export type MarketAction = "publish" | "republish" | "withdraw";

export interface MarketMenuItem
{
    readonly action: MarketAction;
    readonly label: string;
}

/**
 * 에이전트 상세의 ⋯ 에 설 마켓 항목. 올린 적 없거나 내렸으면 「마켓플레이스에 게시하기」, 올렸으면 「마켓플레이스에서 내리기」이고 원본이 마지막으로 올린 버전보다
 * 새것이면 「새 버전을 마켓플레이스에 게시하기」가 그 앞에 선다. 보관한 에이전트에는 서지 않는다.
 */
export const marketMenu = (agent: { readonly version: number; readonly archived?: boolean }, market: OwnMarket | undefined): ReadonlyArray<MarketMenuItem> =>
{
    if (agent.archived === true)
    {
        return [];
    }

    if (market === undefined || market.withdrawn)
    {
        return [{ action: "publish", label: "마켓플레이스에 게시하기" }];
    }

    return [
        ...(hasUnmarketedVersion(agent, market) ? [{ action: "republish" as const, label: "새 버전을 마켓플레이스에 게시하기" }] : []),
        { action: "withdraw", label: "마켓플레이스에서 내리기" },
    ];
};

/** 제목 옆에 설 마켓의 배지. 올린 적 없거나 내렸으면 없다 */
export const marketBadge = (market: OwnMarket | undefined): { readonly label: string; readonly tone: "secondary" | "outline" | "destructive" } | undefined =>
{
    if (market === undefined || market.withdrawn)
    {
        return undefined;
    }

    if (market.version === undefined)
    {
        return market.latestReview === "rejected" ? { label: "마켓 심사 거절", tone: "destructive" } : { label: "마켓 심사 중", tone: "outline" };
    }

    if (pendingMarketVersion(market) !== undefined)
    {
        return { label: `마켓 v${market.version} · 새 버전 심사 중`, tone: "secondary" };
    }

    return market.latestReview === "rejected" && market.latestVersion > market.version
        ? { label: `마켓 v${market.version} · 새 버전 거절`, tone: "secondary" }
        : { label: `마켓 v${market.version}`, tone: "secondary" };
};

/**
 * 마켓에서 내린 뒤의 알림. 게시는 창 안에서 끝나고 배지가 「마켓 심사 중」으로 바뀌어 따로 알리지 않는다(실패는 창 안에 선다).
 */
export const withdrawToast = { done: "마켓플레이스에서 내렸어요", failed: "마켓플레이스에서 내리지 못했어요" } as const;

/** 거절된 마지막 버전의 이유 줄. 배지 아래에 따로 서고 에이전트의 설명을 대신하지 않는다. 내렸거나 거절되지 않았으면 없다 */
export const rejectionNote = (market: OwnMarket | undefined): string | undefined =>
    market === undefined || market.withdrawn || market.latestReview !== "rejected" || market.rejectReason === undefined ? undefined : `거절 사유: ${market.rejectReason}`;

/** 올린 쪽의 꼬리표. 앱 스토어처럼 「만든 곳 · {이름}」 꼴이다(조직 이름이거나 「기본 제공」) */
export const madeBy = (publisherName: string): string => `만든 곳 · ${publisherName}`;

const UNLISTED_LABELS: Readonly<Record<UnlistedApp["kind"], string>> = {
    org: "조직 앱",
    upload: "업로드한 플러그인",
    custom: "커스텀 커넥터",
    unlisted: "게시 전 버전",
    missing: "추가하지 않은 앱",
};

/** 마켓에 올리지 못한 까닭의 글. 창구가 400 · 409 의 `error` 로 싣고 화면이 그대로 보인다. 빼야 할 앱은 이름으로 적는다 */
export const marketRefusalText = (reason: "missing" | "archived" | "current" | "apps-unset" | "not-store", apps: ReadonlyArray<Pick<UnlistedApp, "kind"> & { readonly name: string }> = []): string =>
{
    switch (reason)
    {
        case "missing":
            return "에이전트를 찾을 수 없어요.";
        case "archived":
            return "보관한 에이전트는 게시할 수 없어요.";
        case "current":
            return "이 버전은 이미 마켓플레이스에 올렸어요.";
        case "apps-unset":
            return "이 에이전트가 쓸 앱을 정해야 게시할 수 있어요. 구성 탭의 「앱」에서 앱을 골라 주세요.";
        case "not-store":
            return `스토어에 있는 앱만 쓰는 에이전트를 게시할 수 있어요. 이 앱을 빼 주세요: ${apps.map((app) => `${app.name}(${UNLISTED_LABELS[app.kind]})`).join(", ")}`;
    }
};
