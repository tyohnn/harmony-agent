import { describe, expect, it } from "vitest";

import { markdownImage } from "./markdownImage";

describe("마크다운의 그림", () =>
{
    it("바깥 주소의 그림은 그리지 않고 링크 글로 바꾼다 — 보는 사람의 브라우저가 열자마자 바깥으로 요청을 보내지 않게(드라이브 · 앱의 바깥 판정을 지나지 않는 길)", () =>
    {
        expect(markdownImage("https://tracker.example/pixel.png", "열람 표시")).toEqual({ kind: "link", href: "https://tracker.example/pixel.png", text: "열람 표시" });
        expect(markdownImage("http://example.com/a.png", "")).toEqual({ kind: "link", href: "http://example.com/a.png", text: "http://example.com/a.png" });
        expect(markdownImage("//example.com/a.png", "그림")).toEqual({ kind: "link", href: "//example.com/a.png", text: "그림" });
    });

    it("같은 출처의 경로 · data: 의 그림 · blob: 은 그림으로 그린다", () =>
    {
        expect(markdownImage("/api/files/f1", "첨부")).toEqual({ kind: "image", src: "/api/files/f1", alt: "첨부" });
        expect(markdownImage("images/a.png", "")).toEqual({ kind: "image", src: "images/a.png", alt: "" });
        expect(markdownImage("data:image/png;base64,iVBORw0KGgo=", "점")).toEqual({ kind: "image", src: "data:image/png;base64,iVBORw0KGgo=", alt: "점" });
        expect(markdownImage("blob:http://localhost:3800/0b1c", "")).toEqual({ kind: "image", src: "blob:http://localhost:3800/0b1c", alt: "" });
    });

    it("그림이 아닌 data: · 다른 스킴 · 빈 주소는 그림으로 그리지 않는다", () =>
    {
        expect(markdownImage("data:text/html;base64,PHNjcmlwdD4=", "x")).toEqual({ kind: "text", text: "x" });
        expect(markdownImage("ftp://example.com/a.png", "")).toEqual({ kind: "link", href: "ftp://example.com/a.png", text: "ftp://example.com/a.png" });
        expect(markdownImage(undefined, "그림")).toEqual({ kind: "text", text: "그림" });
        expect(markdownImage("", "")).toEqual({ kind: "text", text: "" });
    });
});
