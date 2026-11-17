import { describe, expect, it } from "vitest";

import { listingMetaOf, matchesTemplate, nextCursor } from "./catalog";

describe("앱 서버의 목록", () =>
{
    it("답에 nextCursor 가 있으면 다음 페이지을 읽고, 없거나 앞서 받은 커서면 멈춘다", () =>
    {
        expect(nextCursor({ nextCursor: "2" }, new Set())).toBe("2");
        expect(nextCursor({}, new Set())).toBeUndefined();
        expect(nextCursor({ nextCursor: "" }, new Set())).toBeUndefined();
        expect(nextCursor({ nextCursor: "2" }, new Set(["2"]))).toBeUndefined();
    });

    it("리소스 프레임의 단순 치환은 / 를 넘지 않는 한 덩이에 맞고, 나머지 표현은 아무 문자열에 맞는다", () =>
    {
        expect(matchesTemplate("ui://todo/{name}.html", "ui://todo/board.html")).toBe(true);
        expect(matchesTemplate("ui://todo/{name}.html", "ui://todo/a/board.html")).toBe(false);
        expect(matchesTemplate("ui://todo/{+path}", "ui://todo/a/board.html")).toBe(true);
        expect(matchesTemplate("ui://todo/board.html", "ui://todo/boardXhtml")).toBe(false);
    });

    it("화면 프레임의 _meta 는 리소스 목록에서 먼저 찾고, 없으면 처음 맞는 리소스 프레임에서 찾는다", () =>
    {
        const resources = [{ uri: "ui://todo/board.html", _meta: { ui: { prefersBorder: true } } }];
        const templates = [{ uriTemplate: "ui://todo/{name}.html", _meta: { ui: { prefersBorder: false } } }];

        expect(listingMetaOf(resources, templates, "ui://todo/board.html")).toEqual({ ui: { prefersBorder: true } });
        expect(listingMetaOf(resources, templates, "ui://todo/detail.html")).toEqual({ ui: { prefersBorder: false } });
        expect(listingMetaOf(resources, templates, "ui://other/x.html")).toBeUndefined();
    });
});
