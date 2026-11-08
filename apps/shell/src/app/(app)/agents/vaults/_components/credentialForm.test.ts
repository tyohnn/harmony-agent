import { describe, expect, it } from "vitest";

import { blankForm, ready, toDraft } from "./credentialForm";

describe("자격 증명 양식", () =>
{
    it("비운 이름은 초안에 싣지 않고, 주소의 앞뒤 빈칸을 걷는다", () =>
    {
        expect(toDraft({ ...blankForm("mcp_oauth"), serverUrl: " https://mcp.example.com " })).toEqual({ type: "mcp_oauth", serverUrl: "https://mcp.example.com" });
    });

    it("환경 변수는 호스트 글을 목록으로 나누고 제한 없음이면 호스트를 싣지 않는다", () =>
    {
        const form = { ...blankForm("env_var"), envName: "MY_KEY", value: "v", hosts: "a.example.com,\nb.example.com", acknowledged: true };

        expect(toDraft(form)).toMatchObject({ networking: { type: "limited", allowedHosts: ["a.example.com", "b.example.com"] }, injection: { headers: true, body: false } });
        expect(toDraft({ ...form, mode: "unrestricted" })).toMatchObject({ networking: { type: "unrestricted" } });
    });

    it("환경 변수는 확인 표시를 해야 보낼 수 있다", () =>
    {
        const form = { ...blankForm("env_var"), envName: "K", value: "v" };

        expect(ready(form)).toBe(false);
        expect(ready({ ...form, acknowledged: true })).toBe(true);
        expect(ready({ ...blankForm("bearer"), serverUrl: "https://x.com" })).toBe(false);
    });
});
