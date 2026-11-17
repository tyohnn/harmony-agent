import { describe, expect, it } from "vitest";

import { decodeShare, outcomeOf, publishedOf, shaped, sharedOpeningOf, sharedRowsOf, UNREAD } from "./shareResult";

const SNAPSHOT = { appId: "sample-todo", appName: "할 일 카드", tool: "show_card", resourceUri: "ui://card", flavor: "mcp-app", input: {}, result: null, resource: { html: "<p>카드</p>" } };

const SHARE = { id: "s1", sessionId: "x1", toolUseId: "t1", createdBy: "u1", createdByName: "김지수", createdAt: "2026-11-12T00:00:00.000Z", updatedAt: "2026-11-12T00:00:00.000Z", snapshot: SNAPSHOT };

describe("공유 창구의 답 읽기", () =>
{
    it("성공이면 몸을 값으로 돌려주고 204 의 몸 없음도 성공이다", () =>
    {
        expect(outcomeOf(200, { share: null })).toEqual({ ok: true, value: { share: null } });
        expect(outcomeOf(204, null)).toEqual({ ok: true, value: null });
    });

    it("실패는 창구가 적은 이유를 그대로 담고 없으면 기본 문구를 담는다", () =>
    {
        expect(outcomeOf(403, { error: "공유를 끝낼 수 없어요." })).toEqual({ ok: false, error: "공유를 끝낼 수 없어요." });
        expect(outcomeOf(500, null)).toEqual({ ok: false, error: "공유하지 못했어요. 잠시 뒤 다시 공유해 주세요." });
    });

    it("DM · 비공개 채널의 화면은 실패가 아니라 확인이 필요하다는 종류로 읽는다", () =>
    {
        expect(outcomeOf(409, { error: "대화를 볼 수 없는 멤버도 볼 수 있어요.", reason: "needs-confirm" })).toEqual({ ok: false, error: "대화를 볼 수 없는 멤버도 볼 수 있어요.", needsConfirm: true });
    });

    it("조직이 공개 링크를 막았으면 그 종류로 읽는다", () =>
    {
        expect(outcomeOf(403, { error: "공개 링크를 쓸 수 없어요.", reason: "public-links-off" })).toEqual({ ok: false, error: "공개 링크를 쓸 수 없어요.", publicLinksOff: true });
    });

    it("값의 모양이 다르면 위치마다의 문구로 실패하고 실패는 그대로 넘긴다", () =>
    {
        expect(shaped(outcomeOf(200, { share: 1 }), decodeShare, UNREAD.share)).toEqual({ ok: false, error: UNREAD.share });
        expect(shaped(outcomeOf(409, { error: "확인해 주세요.", reason: "needs-confirm" }), decodeShare, UNREAD.share)).toEqual({ ok: false, error: "확인해 주세요.", needsConfirm: true });
    });

    it("목록과 공개 링크의 답은 모양이 맞을 때만 읽는다", () =>
    {
        const row = { id: "s1", appName: "할 일 카드", createdByName: "김지수", updatedAt: "2026-11-12T00:00:00.000Z", public: false, canManage: true };

        expect(sharedRowsOf({ shares: [row] })).toEqual([row]);
        expect(sharedRowsOf({ shares: [{ id: "s1" }] })).toBeUndefined();
        expect(sharedRowsOf(null)).toBeUndefined();
        expect(publishedOf({ token: "t" })).toBeUndefined();
        expect(publishedOf({ share: SHARE, token: "t" })?.token).toBe("t");
        expect(shaped(outcomeOf(201, SHARE), decodeShare, UNREAD.share)).toMatchObject({ ok: true, value: { id: "s1" } });
    });
});

describe("공유한 화면 하나의 답 읽기", () =>
{
    it("복사본과 샌드박스 프록시를 함께 읽고 프록시의 권한 이름은 빈 값으로 접는다", () =>
    {
        const opened = sharedOpeningOf({ share: SHARE, sandbox: { url: "http://p.example/s", origin: "http://p.example", allow: "", permissions: { camera: { x: 1 } }, prefersBorder: true } });

        expect(opened?.share.id).toBe("s1");
        expect(opened?.sandbox).toEqual({ url: "http://p.example/s", origin: "http://p.example", allow: "", permissions: { camera: {} }, prefersBorder: true });
    });

    it("권한이 없는 프록시는 빈 권한으로 읽고, 모양이 다른 답은 읽지 않는다", () =>
    {
        expect(sharedOpeningOf({ share: SHARE, sandbox: { url: "u", origin: "o", allow: "" } })?.sandbox).toEqual({ url: "u", origin: "o", allow: "", permissions: {} });
        expect(sharedOpeningOf({ share: SHARE })).toBeUndefined();
        expect(sharedOpeningOf({ share: 1, sandbox: { url: "u", origin: "o", allow: "" } })).toBeUndefined();
    });
});
