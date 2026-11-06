import { describe, expect, it } from "vitest";

import { externalLink, redirectDomainsOf } from "./external-link";

const META = { "openai/widgetCSP": { connect_domains: [], redirect_domains: ["https://todo.example.com", "https://*.partner.example"] } };

describe("화면이 여는 바깥 링크(openExternal)", () =>
{
    it("되돌아올 곳의 목록은 ChatGPT 의 openai/widgetCSP.redirect_domains 에서 읽고, 모양이 틀린 값은 버린다", () =>
    {
        expect(redirectDomainsOf({ "openai/widgetCSP": { redirect_domains: ["https://todo.example.com", "javascript:alert(1)", "https://a.example; frame-src *"] } })).toEqual(["https://todo.example.com"]);
        expect(redirectDomainsOf({ ui: { csp: { connectDomains: ["https://todo.example.com"] } } })).toEqual([]);
        expect(redirectDomainsOf(undefined)).toEqual([]);
    });

    it("목록에 든 곳은 바로 열고, 되돌아올 곳을 redirectUrl 로 덧붙인다", () =>
    {
        expect(externalLink("https://todo.example.com/checkout?plan=pro", META, { redirect: true, returnUrl: "http://127.0.0.1:3800/sessions/s1" })).toEqual({
            url: "https://todo.example.com/checkout?plan=pro&redirectUrl=http%3A%2F%2F127.0.0.1%3A3800%2Fsessions%2Fs1",
            trusted: true,
        });
    });

    it("redirectUrl: false 로 청했거나 MCP Apps 의 ui/open-link 면 되돌아올 곳을 붙이지 않는다", () =>
    {
        expect(externalLink("https://todo.example.com/", META, { redirect: false, returnUrl: "http://127.0.0.1:3800/sessions/s1" })).toEqual({ url: "https://todo.example.com/", trusted: true });
    });

    it("와일드카드는 그 아래 이름만 덮고, 포트 · 스킴이 다르면 목록 밖이다", () =>
    {
        expect(externalLink("https://pay.partner.example/x", META, { redirect: false, returnUrl: "" })?.trusted).toBe(true);
        expect(externalLink("https://partner.example/x", META, { redirect: false, returnUrl: "" })?.trusted).toBe(false);
        expect(externalLink("http://todo.example.com/x", META, { redirect: false, returnUrl: "" })?.trusted).toBe(false);
        expect(externalLink("https://todo.example.com:8443/x", META, { redirect: false, returnUrl: "" })?.trusted).toBe(false);
    });

    it("목록 밖의 곳은 사람에게 확인을 받고, 되돌아올 곳을 붙이지 않는다", () =>
    {
        expect(externalLink("https://example.org/", META, { redirect: true, returnUrl: "http://127.0.0.1:3800/sessions/s1" })).toEqual({ url: "https://example.org/", trusted: false });
    });

    it("http(s) 가 아닌 링크는 열지 않는다", () =>
    {
        expect(externalLink("javascript:alert(1)", META, { redirect: true, returnUrl: "" })).toBeUndefined();
        expect(externalLink("not a url", META, { redirect: true, returnUrl: "" })).toBeUndefined();
    });
});
