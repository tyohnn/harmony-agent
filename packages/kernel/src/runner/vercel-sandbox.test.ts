import { describe, expect, it } from "vitest";

import { sandboxNetworkPolicy } from "@os-playground/agents";

import { vercelPolicy } from "./vercel-sandbox";

/**
 * 우리 네트워크 정책을 Vercel Sandbox 의 정책으로 옮기기(2026-11-08). 네트워크 시크릿은 호스트마다 규칙의 `transform` 헤더가 된다.
 */
describe("Vercel Sandbox 의 정책", () =>
{
    it("헤더를 붙일 호스트가 없으면 목록 꼴이고, allow-all 은 그대로다", () =>
    {
        expect(vercelPolicy("allow-all")).toBe("allow-all");
        expect(vercelPolicy({ allow: ["api.example.com"] })).toEqual({ allow: ["api.example.com"] });
    });

    it("헤더를 붙일 호스트가 있으면 호스트마다 규칙을 적고, 그 호스트의 요청은 모두 transform 으로 헤더를 받는다", () =>
    {
        expect(vercelPolicy({ allow: ["*", "api.github.com"], inject: [{ host: "api.github.com", headers: { Authorization: "Bearer x" } }] })).toEqual({
            allow: { "*": [], "api.github.com": [{ transform: [{ headers: { Authorization: "Bearer x" } }] }] },
        });
    });

    it("헤더를 붙일 호스트가 목록에 없어도 규칙을 적고, 제한 없음의 시크릿도 우리 정책을 지나 그 호스트에 헤더가 붙는다", () =>
    {
        const transform = [{ transform: [{ headers: { Authorization: "Bearer x" } }] }];

        expect(vercelPolicy({ allow: ["*"], inject: [{ host: "api.github.com", headers: { Authorization: "Bearer x" } }] })).toEqual({ allow: { "*": [], "api.github.com": transform } });
        expect(vercelPolicy(sandboxNetworkPolicy({ networking: { type: "unrestricted" }, required: [], secrets: [{ host: "api.github.com", header: "Authorization", value: "Bearer x" }] }))).toEqual({ allow: { "*": [], "api.github.com": transform } });
    });
});
