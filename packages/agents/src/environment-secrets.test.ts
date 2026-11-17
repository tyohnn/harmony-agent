import { describe, expect, it } from "vitest";

import { validHost } from "./environment";
import { canEditSecrets, envNameUsable, sealSecrets, secretHostUsable, secretIssues, secretsChanged, secretsView, SECRETS_LIMIT, type StoredEnvironmentSecrets } from "./environment-secrets";

/**
 * 환경의 비밀(2026-11-08). 값은 받는 모양에만 있고, 밖으로 내는 모양에는 이름 · 호스트 · 헤더만 있다.
 */
const existing: StoredEnvironmentSecrets = {
    env_vars: [{ name: "MY_API_KEY", sealed: "sealed-env" }],
    network: [{ host: "api.github.com", header: "Authorization", sealed: "sealed-host" }],
};

describe("환경의 비밀", () =>
{
    it("밖으로 내는 모양에는 값도 봉인한 텍스트도 없다", () =>
    {
        expect(secretsView(existing)).toEqual({ env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com", header: "Authorization" }] });
        expect(secretsView(undefined)).toEqual({ env_vars: [], network: [] });
    });

    it("값을 비운 줄은 같은 이름(호스트)이 봉인돼 있을 때만 받고, 새 이름은 값이 있어야 한다", () =>
    {
        expect(secretIssues({ env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "api.github.com" }] }, validHost, existing)).toEqual([]);
        expect(secretIssues({ env_vars: [{ name: "OTHER" }], network: [{ host: "api.example.com", value: "" }] }, validHost, existing)).toEqual([
            { kind: "missing_secret_value", at: "secrets.env_vars.0" },
            { kind: "missing_secret_value", at: "secrets.network.0" },
        ]);
    });

    it("셸의 이름 모양 · 실행기가 쓰는 이름 · 겹친 이름과 호스트(와일드카드는 받지 않는다) · 헤더 모양 · 값 길이 · 줄 수를 검사한다", () =>
    {
        const issues = secretIssues({
            env_vars: [{ name: "1BAD", value: "x" }, { name: "PATH", value: "x" }, { name: "OS_PLAYGROUND_TOKEN", value: "x" }, { name: "A", value: "x" }, { name: "A", value: "x" }, { name: "LONG", value: "가".repeat(8193) }],
            network: [{ host: "api.example.org", value: "x" }, { host: "API.example.com", value: "x" }, { host: "api.example.com", value: "x" }, { host: "x.example.com", header: "나쁜 헤더", value: "x" }, { host: "https://y.com", value: "x" }, { host: "*.vercel.app", value: "x" }],
        }, validHost);

        expect(issues.map((issue) => `${issue.kind}@${issue.at}`)).toEqual([
            "invalid_env_name@secrets.env_vars.0",
            "reserved_env_name@secrets.env_vars.1",
            "reserved_env_name@secrets.env_vars.2",
            "duplicate_env_name@secrets.env_vars.4",
            "secret_value_too_long@secrets.env_vars.5",
            "duplicate_secret_host@secrets.network.2",
            "invalid_secret_header@secrets.network.3",
            "invalid_secret_host@secrets.network.4",
            "invalid_secret_host@secrets.network.5",
        ]);
        expect(secretIssues({ env_vars: ["HTTPS_PROXY", "node_options", "LD_PRELOAD", "BASH_ENV"].map((name) => ({ name, value: "x" })), network: [] }, validHost).map((issue) => issue.kind)).toEqual(Array(4).fill("reserved_env_name"));
        expect(secretIssues({ env_vars: Array.from({ length: SECRETS_LIMIT + 1 }, (_, index) => ({ name: `V${index}`, value: "x" })), network: [] }, validHost)).toEqual([{ kind: "too_many_secrets", at: "secrets.env_vars" }]);
    });

    it("봉인은 값이 있는 줄만 줄의 위치로 봉인하고, 비운 줄은 지금 텍스트를 옮기며, 초안에 없는 줄은 빠진다. 헤더는 비우면 Authorization 이고 호스트는 소문자다", () =>
    {
        const slots: Array<string> = [];
        const sealed = sealSecrets(
            { env_vars: [{ name: " MY_API_KEY " }, { name: "REGION", value: "ap" }], network: [{ host: "API.Example.com", value: "Bearer x" }] },
            existing,
            (plain, slot) =>
            {
                slots.push(slot);

                return `sealed(${plain})`;
            },
        );

        expect(sealed).toEqual({
            env_vars: [{ name: "MY_API_KEY", sealed: "sealed-env" }, { name: "REGION", sealed: "sealed(ap)" }],
            network: [{ host: "api.example.com", header: "Authorization", sealed: "sealed(Bearer x)" }],
        });
        expect(slots).toEqual(["env:REGION", "host:api.example.com"]);
    });

    it("값을 적은 줄이 없고 줄의 이름 · 호스트 · 헤더가 턴까지 같으면 비밀을 바꾸지 않은 것이다", () =>
    {
        const same = { env_vars: [{ name: "MY_API_KEY" }], network: [{ host: "API.github.com" }] };

        expect(secretsChanged(undefined, existing)).toBe(false);
        expect(secretsChanged(same, existing)).toBe(false);
        expect(secretsChanged({ ...same, env_vars: [{ name: "MY_API_KEY", value: "새 값" }] }, existing)).toBe(true);
        expect(secretsChanged({ ...same, env_vars: [] }, existing)).toBe(true);
        expect(secretsChanged({ ...same, network: [{ host: "api.github.com", header: "X-Token" }] }, existing)).toBe(true);
    });

    it("세션에 담을 때도 같은 규칙이다: 실행기 · 클로드 코드가 쓰는 이름(CLAUDE_ 포함)과 와일드카드 호스트는 담지 않는다", () =>
    {
        expect(envNameUsable("MY_API_KEY")).toBe(true);
        expect(["CLAUDE_CONFIG_DIR", "ANTHROPIC_CUSTOM_HEADERS", "OS_PLAYGROUND_X", "NODE_OPTIONS", "1BAD"].some(envNameUsable)).toBe(false);
        expect(secretHostUsable("api.github.com", validHost)).toBe(true);
        expect(secretHostUsable("*.vercel.app", validHost)).toBe(false);
    });

    it("비밀은 조직 소유자와 만든 사람만 바꾸고, 만든 사람이 없는 환경은 소유자만, 사람 없이 실행되는 경로는 아무도 바꾸지 못한다", () =>
    {
        expect(canEditSecrets({ userId: "u1", role: "owner" }, "u2")).toBe(true);
        expect(canEditSecrets({ userId: "u2", role: "member" }, "u2")).toBe(true);
        expect(canEditSecrets({ userId: "u3", role: "member" }, "u2")).toBe(false);
        expect(canEditSecrets({ userId: "u3", role: "member" }, undefined)).toBe(false);
        expect(canEditSecrets({ userId: "u1", role: "owner" }, undefined)).toBe(true);
        expect(canEditSecrets(undefined, "u2")).toBe(false);
    });
});
