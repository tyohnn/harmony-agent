import { hasUnsharedVersion, type AgentListingStatus } from "@os-playground/agents";

import { hasFinal } from "./josa";

/**
 * 에이전트의 조직 공유가 화면에 세우는 것(2026-11-23, `docs/decisions/2026-11-23-에이전트는-게시본으로-조직에-공유하고-그대로-고용한다.md`). 판정은 도메인의
 * `agent-listing.ts` 이고, 여기서는 화면의 단추 · 배지 · 글을 고른다.
 *
 * ⚠ 단추 이름과 글은 `ux-writing` 을 따른다. 「게시본」은 코드의 말이고 화면에서는 「공유」라 부른다. 거두기는 화면에서 앱 화면의 공유와 같은 「공유 끝내기」다.
 */
export type ShareAction = "share" | "republish" | "withdraw";

export interface ShareMenuItem
{
    readonly action: ShareAction;
    readonly label: string;
}

/** 내 에이전트 정의의 조직 공유 상태. 게시본이 없으면 `undefined` 다 */
export interface OwnListing
{
    readonly id: string;
    readonly version: number;
    readonly status: AgentListingStatus;
}

/**
 * 에이전트 상세의 ⋯ 에 설 공유 항목. 공유한 적 없거나 거뒀으면 「조직에 공유」, 공유 중이면 「공유 거두기」이고 원본이 공유 중인 버전보다 새것이면
 * 「새 버전 공유」가 그 앞에 선다. 보관한 에이전트에는 서지 않는다.
 */
export const shareMenu = (agent: { readonly version: number; readonly archived?: boolean }, listing: OwnListing | undefined): ReadonlyArray<ShareMenuItem> =>
{
    if (agent.archived === true)
    {
        return [];
    }

    if (listing === undefined || listing.status !== "published")
    {
        return [{ action: "share", label: "조직에 공유하기" }];
    }

    return [
        ...(hasUnsharedVersion(agent, listing) ? [{ action: "republish" as const, label: "새 버전 공유하기" }] : []),
        { action: "withdraw", label: "공유 끝내기" },
    ];
};

/** 공유 항목을 누른 뒤의 알림. 성공과 실패의 제목이다 */
export const shareToast = (action: ShareAction): { readonly done: string; readonly failed: string } =>
{
    switch (action)
    {
        case "share":
            return { done: "조직에 공유했어요", failed: "공유하지 못했어요" };
        case "republish":
            return { done: "새 버전을 공유했어요", failed: "공유하지 못했어요" };
        case "withdraw":
            return { done: "공유를 끝냈어요", failed: "공유를 끝내지 못했어요" };
    }
};

export interface ListingAppRow
{
    readonly id: string;
    readonly name: string;
    readonly added: boolean;
}

/** 고용 화면의 「이 에이전트가 쓰는 앱」 가운데 내게 없는 앱. 없으면 그 앱은 대화에 실리지 않는다 */
export const missingApps = (apps: ReadonlyArray<ListingAppRow>): ReadonlyArray<ListingAppRow> => apps.filter((app) => !app.added);

/** 내게 없는 앱의 안내. 마지막 앱 이름의 끝소리로 「을」 · 「를」을 고른다 */
export const missingAppsNote = (apps: ReadonlyArray<Pick<ListingAppRow, "name">>): string =>
{
    const names = apps.map((app) => app.name).join(", ");

    return `${names}${hasFinal(names) ? "을" : "를"} 추가하면 이 에이전트가 쓸 수 있어요.`;
};
