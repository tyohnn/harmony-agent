import { Schema } from "effect";

import { LINK_FRESH_MS } from "@os-playground/agents";

/**
 * 「브라우저 연결」 화면이 읽는 창구의 답과 화면에 서는 상태(2026-11-09). 열쇠의 원문은 만든 답에만 온다.
 * 읽기는 서버가(`browser-link/_lib/loadBrowserLinks.ts`), 만들기와 끊기는 Server Action 이(`(app)/_lib/browserLinkActions.ts`) 한다.
 */
export const BrowserLinkSummary = Schema.Struct({
    id: Schema.String,
    label: Schema.String,
    createdAt: Schema.String,
    lastSeenAt: Schema.optionalKey(Schema.String),
    revokedAt: Schema.optionalKey(Schema.String),
});

export type BrowserLinkSummary = typeof BrowserLinkSummary.Type;

export const BrowserLinks = Schema.Struct({ links: Schema.Array(BrowserLinkSummary) });

export const BrowserLinkCreated = Schema.Struct({ link: BrowserLinkSummary, token: Schema.String });

export type LinkState = "live" | "idle" | "never" | "revoked";

/** 열쇠 하나의 상태. 확장이 90초 안에 물었으면 이어져 있다(판정의 `browserTarget` 과 같은 경계) */
export const linkState = (link: Pick<BrowserLinkSummary, "lastSeenAt" | "revokedAt">, now: number): LinkState =>
{
    if (link.revokedAt !== undefined)
    {
        return "revoked";
    }

    if (link.lastSeenAt === undefined)
    {
        return "never";
    }

    return now - Date.parse(link.lastSeenAt) <= LINK_FRESH_MS ? "live" : "idle";
};

export const LINK_STATE_LABEL: Readonly<Record<LinkState, string>> = {
    live: "연결됨",
    idle: "꺼짐",
    never: "연결 전",
    revoked: "연결 끊김",
};
