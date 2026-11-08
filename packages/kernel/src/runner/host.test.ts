import { describe, expect, it } from "vitest";

import { withSeatEnv } from "./host";

/**
 * 자리의 환경 변수를 실행기의 환경에 더하기(2026-11-08). 로컬 · 같은 프로세스 어댑터가 쓰고, 샌드박스 어댑터는 고른 환경 위에 같은 것을 쓴다.
 */
describe("자리의 환경 변수", () =>
{
    it("자리의 환경 변수를 더하되 받은 환경(실행기의 열쇠 · 고른 이름)이 이기고, 비밀이 없으면 받은 그대로다", () =>
    {
        const seat = { key: "d1/dm:u1", secrets: { env: { MY_API_KEY: "sk", PATH: "/덮기" }, headers: [{ host: "api.github.com", header: "Authorization", value: "Bearer x" }] } };

        expect(withSeatEnv(seat, { PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://os.example.com" })).toEqual({ MY_API_KEY: "sk", PATH: "/usr/bin", ANTHROPIC_BASE_URL: "https://os.example.com" });
        expect(withSeatEnv({ key: "session/s1" }, { PATH: "/usr/bin" })).toEqual({ PATH: "/usr/bin" });
    });
});
