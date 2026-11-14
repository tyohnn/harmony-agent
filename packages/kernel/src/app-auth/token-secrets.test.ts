import { describe, expect, it } from "vitest";

import { openSecrets, sealJson, TokenSecrets } from "./credentials";

/**
 * 봉인한 토큰 묶음(`TokenSecrets`)의 모양. 금고의 키는 이 테스트가 지은 고정 키라 서버도 금고 설정도 없이 실행된다.
 */
const KEY = Buffer.alloc(32, 3);
const CONTEXT = "tenant/app/tokens/org";
const SECRETS: TokenSecrets = { accessToken: "at_1", refreshToken: "rt_1", tokenEndpoint: "https://as.example.com/token", clientAuth: "none" };

describe("봉인한 토큰 묶음", () =>
{
    it("등록 방식과 콜백은 묶음의 칸이 아니다", () =>
    {
        expect(Object.keys(TokenSecrets.fields)).not.toContain("registration");
        expect(Object.keys(TokenSecrets.fields)).not.toContain("redirectUri");
    });

    it("등록 방식과 콜백을 싣던 지난 줄도 그대로 풀리고, 그 두 칸은 버린다", () =>
    {
        const legacy = sealJson(KEY, { ...SECRETS, registration: "dcr", redirectUri: "http://127.0.0.1:3800/api/apps/a/oauth/callback" }, CONTEXT);

        expect(openSecrets([KEY], legacy, CONTEXT)).toEqual(SECRETS);
    });
});
