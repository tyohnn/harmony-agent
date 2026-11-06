import { describe, expect, it } from "vitest";

import { assertionBody, assertionClaims, audienceMark, JWT_BEARER } from "./assertion";

/**
 * 채널의 신원 증서. 에이전트는 로그인하지 않고, 커널이 서명한 증서로 짧은 토큰을 받는다.
 */
const NOW = new Date("2026-11-05T10:00:00.000Z");

const input = {
    issuer: "https://os.example",
    subject: "https://os.example/channels/team/t1",
    actor: "https://os.example/deployments/d1",
    tokenEndpoint: "https://auth.lawfirm.example/token",
    tenantId: "tenant-1",
    channel: "team:t1",
    subjects: ["lawyer-lee", "lawyer-kim", "lawyer-lee"],
    unlinked: 1,
    scope: "cases.read",
    now: NOW,
    jti: "j1",
};

describe("채널의 신원 증서", () =>
{
    it("발급자 · 채널의 신원 · 부른 배포 · 토큰 끝점 · 5분의 수명 · 한 번 쓰는 번호와 연결한 구성원 · 연결하지 않은 구성원의 수를 싣는다", () =>
    {
        expect(assertionClaims(input)).toEqual({
            iss: "https://os.example",
            sub: "https://os.example/channels/team/t1",
            aud: "https://auth.lawfirm.example/token",
            iat: NOW.getTime() / 1000,
            exp: NOW.getTime() / 1000 + 300,
            jti: "j1",
            act: { sub: "https://os.example/deployments/d1" },
            "os:tenant": "tenant-1",
            "os:channel": "team:t1",
            "os:audience": ["lawyer-kim", "lawyer-lee"],
            "os:unlinked": 1,
            scope: "cases.read",
        });
    });

    it("부른 배포가 없으면 act 를 싣지 않고, 구성원의 지문은 차례와 겹침에 상관없으며 연결하지 않은 사람의 수가 다르면 다르다", () =>
    {
        const { actor: _actor, ...rest } = input;

        expect(assertionClaims(rest)).not.toHaveProperty("act");
        expect(audienceMark(["b", "a", "a"], 0)).toBe(audienceMark(["a", "b"], 0));
        expect(audienceMark(["a", "b"], 0)).not.toBe(audienceMark(["a", "b"], 1));
    });

    it("토큰 끝점에는 JWT bearer grant 와 증서와 자원을 보낸다", () =>
    {
        expect(assertionBody({ assertion: "x.y.z", resource: "https://mcp.lawfirm.example/mcp", scope: "cases.read" })).toEqual({ grant_type: JWT_BEARER, assertion: "x.y.z", resource: "https://mcp.lawfirm.example/mcp", scope: "cases.read" });
    });
});
