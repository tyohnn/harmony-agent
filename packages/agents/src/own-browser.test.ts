import { describe, expect, it } from "vitest";

import { browserTarget, browserHostAllowed, LINK_FRESH_MS, type BrowserLinkView } from "./own-browser";
import type { Audience } from "./visibility";

/**
 * 사람의 브라우저(확장)를 선택하는 규칙
 * (`docs/decisions/2026-11-09-사람이-앉아-있을-때는-그-사람의-브라우저를-확장으로-잇는다.md`).
 */
const NOW = 1_000_000_000;
const ME = "user-me";
const OTHER = "user-other";
const dm: Audience = { kind: "person", userId: ME };
const link: BrowserLinkView = { id: "link-1", userId: ME, lastSeenAt: NOW - 10_000, revoked: false };
const channel: Audience = { kind: "channel", channel: { kind: "project", projectId: "p1" } };

describe("사람의 브라우저 선택하기", () =>
{
    it("사람의 브라우저는 그 사람이 연 DM 과 그 DM 의 스레드에서, 그 사람이 시작한 턴에만 선택한다 — 다른 사람이 보는 대화에 그 사람의 계정으로 읽은 것이 남지 않게 한다", () =>
    {
        expect(browserTarget({ audience: dm, turnStarter: ME, link, now: NOW })).toEqual({ kind: "own", userId: ME, linkId: "link-1" });
        expect(browserTarget({ audience: dm, turnStarter: OTHER, link, now: NOW })).toEqual({ kind: "seat" });
        expect(browserTarget({ audience: dm, turnStarter: ME, link: { ...link, userId: OTHER }, now: NOW })).toEqual({ kind: "seat" });
    });

    it("채널 · 프로젝트의 스레드와 코디네이터의 채널 세션은 사람의 브라우저를 선택하지 않고 자리의 브라우저로 간다", () =>
    {
        expect(browserTarget({ audience: channel, turnStarter: ME, link, now: NOW })).toEqual({ kind: "seat" });
        expect(browserTarget({ audience: { kind: "channel", channel: { kind: "project", projectId: "p2" } }, turnStarter: ME, link, now: NOW })).toEqual({ kind: "seat" });
    });

    it("고용한 에이전트가 실행한 턴(일정 · 웹훅 · 앱 이벤트 · 지금 실행)은 앉아 있는 사람이 없어 자리의 브라우저로 간다", () =>
    {
        expect(browserTarget({ audience: { kind: "org" }, turnStarter: undefined, link, now: NOW })).toEqual({ kind: "seat" });
        expect(browserTarget({ audience: { kind: "org" }, turnStarter: ME, link, now: NOW })).toEqual({ kind: "seat" });
        expect(browserTarget({ audience: dm, turnStarter: undefined, link, now: NOW })).toEqual({ kind: "seat" });
    });

    it("확장이 마지막으로 물은 지 90초째까지는 이어진 것이고 90초가 넘으면 자리의 브라우저로 간다", () =>
    {
        expect(LINK_FRESH_MS).toBe(90_000);
        expect(browserTarget({ audience: dm, turnStarter: ME, link: { ...link, lastSeenAt: NOW - 90_000 }, now: NOW }).kind).toBe("own");
        expect(browserTarget({ audience: dm, turnStarter: ME, link: { ...link, lastSeenAt: NOW - 90_001 }, now: NOW }).kind).toBe("seat");
        expect(browserTarget({ audience: dm, turnStarter: ME, link: { ...link, lastSeenAt: undefined }, now: NOW }).kind).toBe("seat");
        expect(browserTarget({ audience: dm, turnStarter: ME, link: undefined, now: NOW }).kind).toBe("seat");
    });

    it("거둔 잇기 키는 이어진 것으로 보지 않는다", () =>
    {
        expect(browserTarget({ audience: dm, turnStarter: ME, link: { ...link, revoked: true }, now: NOW })).toEqual({ kind: "seat" });
    });

    it("처음 가는 호스트는 묻고, 그 사람이 「항상 허용」한 호스트는 묻지 않는다 — 기억은 사람 × 호스트이고 다른 사람의 허용은 빌려 오지 않는다", () =>
    {
        const remembered = [{ userId: ME, host: "mail.example.com" }, { userId: OTHER, host: "docs.example.com" }];

        expect(browserHostAllowed({ userId: ME, host: "mail.example.com", remembered })).toBe(true);
        expect(browserHostAllowed({ userId: ME, host: "MAIL.example.com", remembered })).toBe(true);
        expect(browserHostAllowed({ userId: ME, host: "docs.example.com", remembered })).toBe(false);
        expect(browserHostAllowed({ userId: ME, host: "example.com", remembered })).toBe(false);
        expect(browserHostAllowed({ userId: ME, host: "evil.mail.example.com", remembered })).toBe(false);
    });
});
