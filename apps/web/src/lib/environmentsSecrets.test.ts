import { describe, expect, it } from "vitest";

import { envRowsOf, networkRowsOf, secretsOf } from "./environmentsSecrets";

/**
 * 환경 양식의 비밀 줄(2026-11-08). 창구는 값을 돌려주지 않으므로 저장한 줄의 값 칸은 비어 있고, 비운 채로 보내면 지금 값을 둔다.
 */
describe("환경 양식의 비밀 줄", () =>
{
    it("창구가 돌려준 이름 · 호스트 · 헤더는 값이 빈 저장한 줄이 된다", () =>
    {
        const shown = { env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com", header: "X-Token" }] };

        expect(envRowsOf(shown)).toEqual([{ name: "MY_API_KEY", value: "", saved: true }]);
        expect(networkRowsOf(shown)).toEqual([{ host: "api.github.com", header: "X-Token", value: "", saved: true }]);
        expect(envRowsOf(undefined)).toEqual([]);
    });

    it("보낼 때 값을 비운 줄은 값 칸을 빼서 지금 값을 두게 하고, 이름 · 호스트의 앞뒤 빈칸은 걷는다", () =>
    {
        expect(secretsOf(
            [{ name: " MY_API_KEY ", value: "", saved: true }, { name: "REGION", value: "ap", saved: false }],
            [{ host: " api.github.com ", header: "Authorization", value: "Bearer x", saved: false }],
        )).toEqual({
            env_vars: [{ name: "MY_API_KEY" }, { name: "REGION", value: "ap" }],
            network: [{ host: "api.github.com", header: "Authorization", value: "Bearer x" }],
        });
    });
});
