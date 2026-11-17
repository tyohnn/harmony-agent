import { describe, expect, it } from "vitest";

import { checkLogo, LOGO_LIMIT } from "./bundle-logo";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

describe("패키지의 로고", () =>
{
    it("PNG · JPEG · WebP · SVG 는 이름이 아니라 바이트의 헤더로 구분한다", () =>
    {
        expect(checkLogo(PNG)).toEqual({ ok: true, contentType: "image/png" });
        expect(checkLogo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ ok: true, contentType: "image/jpeg" });
        expect(checkLogo(new Uint8Array([...bytes("RIFF"), 0, 0, 0, 0, ...bytes("WEBP")]))).toEqual({ ok: true, contentType: "image/webp" });
        expect(checkLogo(bytes('<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>'))).toEqual({ ok: true, contentType: "image/svg+xml" });
        expect(checkLogo(bytes("GIF89a"))).toMatchObject({ ok: false });
    });

    it("비었거나 256KB 를 넘으면 받지 않는다", () =>
    {
        expect(checkLogo(new Uint8Array())).toMatchObject({ ok: false });
        expect(checkLogo(new Uint8Array(LOGO_LIMIT + 1).fill(0x89))).toMatchObject({ ok: false, reason: "로고가 너무 커요(256KB 까지)." });
    });

    it("스크립트 · foreignObject · 이벤트 속성 · javascript: · 바깥 주소 · 엔티티가 있는 SVG 는 받지 않는다", () =>
    {
        for (const inner of [
            "<script>alert(1)</script>",
            "<foreignObject><div/></foreignObject>",
            '<rect onload="alert(1)"/>',
            '<a href="javascript:alert(1)"><rect/></a>',
            '<image href="https://evil.example/x.png"/>',
            '<use xlink:href="//evil.example/x.svg#a"/>',
        ])
        {
            expect(checkLogo(bytes(`<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`)), inner).toMatchObject({ ok: false });
        }

        expect(checkLogo(bytes('<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>'))).toMatchObject({ ok: false });
        expect(checkLogo(bytes('<svg xmlns="http://www.w3.org/2000/svg"><use href="#a"/></svg>'))).toEqual({ ok: true, contentType: "image/svg+xml" });
    });
});
