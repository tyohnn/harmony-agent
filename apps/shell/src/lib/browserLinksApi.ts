import { Schema } from "effect";

import { LINK_FRESH_MS } from "@os-playground/agents";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 「브라우저 연결」 화면이 부르는 창구와 화면에 서는 상태(2026-11-09). 열쇠의 원문은 만든 답에만 온다.
 */
export const BrowserLinkSummary = Schema.Struct({
    id: Schema.String,
    label: Schema.String,
    createdAt: Schema.String,
    lastSeenAt: Schema.optionalKey(Schema.String),
    revokedAt: Schema.optionalKey(Schema.String),
});

export type BrowserLinkSummary = typeof BrowserLinkSummary.Type;

const Links = Schema.Struct({ links: Schema.Array(BrowserLinkSummary) });

const Created = Schema.Struct({ link: BrowserLinkSummary, token: Schema.String });

export const fetchBrowserLinks = async (): Promise<Sent<typeof Links.Type>> => send(Links, paths.browserLinksApi());

export const createLink = async (label: string): Promise<Sent<typeof Created.Type>> => send(Created, paths.browserLinksApi(), json("POST", { label }));

export const revokeLink = async (id: string): Promise<Sent<unknown>> => send(Schema.Unknown, paths.browserLinkApi(id), { method: "DELETE" });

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
