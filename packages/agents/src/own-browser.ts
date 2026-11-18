import type { Audience } from "./visibility";

/**
 * 에이전트가 어느 브라우저를 쓰는지(2026-11-09). 사람이 앉아 있고 그 사람만 보는 대화에서는 그 사람의 브라우저(확장)를, 그 밖에서는 자리의 브라우저
 * (13b, 원격)를 쓴다(`docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 *
 * ⚠ **사람의 브라우저는 그 사람의 계정으로 로그인되어 있다.** 쪽에서 읽은 글은 도구 결과로 대화에 남으므로, 청중이 그 사람 하나(DM · 그 DM 의 스레드)이고
 *    그 사람이 보낸 메시지로 시작한 턴에서만 선택한다. 채널은 청중이 여럿이고, 배포된 에이전트가 실행한 턴에는 앉아 있는 사람이 없다.
 * ⚠ 확장이 이어졌는지는 마지막으로 물은 때로 본다. 긴 폴링이 25초마다 다시 오므로 90초째까지 들어가고 그보다 오래되면 꺼진 것으로 본다.
 */
export const LINK_FRESH_MS = 90_000;

/** 판정에 드는 잇기 키의 모양. 키의 원문 · 해시는 싣지 않는다 */
export interface BrowserLinkView
{
    readonly id: string;
    readonly userId: string;
    /** 확장이 마지막으로 물은 때(epoch 밀리초). 한 번도 묻지 않았으면 없다 */
    readonly lastSeenAt: number | undefined;
    readonly revoked: boolean;
}

export type BrowserTarget =
    | { readonly kind: "own"; readonly userId: string; readonly linkId: string }
    | { readonly kind: "seat" };

export interface BrowserTargetInput
{
    /** 그 세션의 청중(`audienceOf`) */
    readonly audience: Audience;
    /** 이 턴을 시작한 사람. 사람 없이 시작한 턴(스케줄러 · 웹훅 · 에이전트가 전한 말)에는 없다 */
    readonly turnStarter: string | undefined;
    /** 턴을 시작한 사람의 잇기 키. 없으면 확장을 잇지 않은 것이다 */
    readonly link: BrowserLinkView | undefined;
    readonly now: number;
}

const SEAT: BrowserTarget = { kind: "seat" };

export const browserTarget = ({ audience, turnStarter, link, now }: BrowserTargetInput): BrowserTarget =>
{
    if (audience.kind !== "person" || turnStarter === undefined || turnStarter !== audience.userId)
    {
        return SEAT;
    }

    if (link === undefined || link.revoked || link.userId !== turnStarter || link.lastSeenAt === undefined || now - link.lastSeenAt > LINK_FRESH_MS)
    {
        return SEAT;
    }

    return { kind: "own", userId: turnStarter, linkId: link.id };
};

/**
 * 에이전트가 그 사람의 브라우저로 이 호스트를 열 때 묻지 않아도 되는가. 그 사람이 「항상 허용」한 호스트만 그렇다.
 * ⚠ 호스트는 그대로 견준다(대소문자만 무시한다). 하위 도메인 · 상위 도메인으로 넓히지 않는다. 메일을 허용했다고 같은 회사의 다른 서비스까지 열리지 않는다.
 */
export const browserHostAllowed = (input: { readonly userId: string; readonly host: string; readonly remembered: ReadonlyArray<{ readonly userId: string; readonly host: string }> }): boolean =>
{
    const host = input.host.toLowerCase();

    return input.remembered.some((entry) => entry.userId === input.userId && entry.host.toLowerCase() === host);
};
