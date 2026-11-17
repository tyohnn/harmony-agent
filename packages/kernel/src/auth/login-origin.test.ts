import { describe, expect, it } from "vitest";

import { crossSiteLogin } from "./login-origin";

const login = (headers: Readonly<Record<string, string>>): Request =>
    new Request("https://shell.example.com/api/auth/login", { method: "POST", headers, body: "{}" });

describe("로그인 창구가 다른 사이트의 요청을 거절하는 판정", () =>
{
    it("같은 사이트의 화면이 JSON 으로 보낸 로그인은 받는다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json", origin: "https://shell.example.com", "sec-fetch-site": "same-origin" }))).toBeUndefined();
    });

    it("요청의 주소가 다른 이름이어도 Host 헤더와 Origin 이 같으면 받는다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json", origin: "http://127.0.0.1:3801", host: "127.0.0.1:3801" }))).toBeUndefined();
    });

    it("Origin 이 없는 브라우저 밖의 요청(테스트 · curl)은 받는다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json; charset=utf-8" }))).toBeUndefined();
    });

    it("다른 사이트의 폼이 text/plain 으로 JSON 을 담아 보낸 로그인은 거절한다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "text/plain", origin: "https://evil.example" }))).toBe("content-type");
    });

    it("본문 형식이 JSON 이어도 다른 호스트의 Origin 이면 거절한다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json", origin: "https://evil.example" }))).toBe("origin");
    });

    it("Sec-Fetch-Site 가 cross-site 나 same-site 면 Origin 이 없어도 거절한다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json", "sec-fetch-site": "cross-site" }))).toBe("origin");
        expect(crossSiteLogin(login({ "content-type": "application/json", "sec-fetch-site": "same-site" }))).toBe("origin");
    });

    it("읽을 수 없는 Origin 은 거절한다", () =>
    {
        expect(crossSiteLogin(login({ "content-type": "application/json", origin: "null" }))).toBe("origin");
    });
});
