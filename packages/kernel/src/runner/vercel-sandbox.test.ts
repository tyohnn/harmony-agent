import { describe, expect, it } from "vitest";

import { sandboxNetworkPolicy } from "@os-playground/agents";

import { INSTALL_LOCK } from "./sandbox-install";
import { asUser, SANDBOX_IMAGE, sandboxParams, vercelPolicy } from "./vercel-sandbox";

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

/**
 * 다른 사용자로 실행하는 샌드박스 명령(보안 리뷰 #32). 진짜 샌드박스에서 실행된 것은 `docs/findings.md` 의 「자리마다의 샌드박스」에 적었다.
 */
describe("다른 사용자로 실행하는 샌드박스 명령", () =>
{
    it("환경의 값은 명령줄에 싣지 않고 이름만 sudo 에 넘겨, 턴의 키가 명령 기록과 cmdline 에 남지 않는다", () =>
    {
        const command = asUser("os-agent", "node", ["/vercel/sandbox/.runner/runner.mjs"], { ANTHROPIC_AUTH_TOKEN: "대리-키", HOME: "/home/os-agent" });

        expect(command.cmd).toBe("sudo");
        expect(command.args.slice(0, 5)).toEqual(["--preserve-env=ANTHROPIC_AUTH_TOKEN,HOME", "-n", "-u", "os-agent", "--"]);
        expect(command.args.slice(-2)).toEqual(["node", "/vercel/sandbox/.runner/runner.mjs"]);
        expect(JSON.stringify(command)).not.toContain("대리-키");
    });

    it("환경이 없으면 sudo 에 이을 이름도 넘기지 않는다", () =>
    {
        const command = asUser("os-agent", "bash", ["-c", "id"]);

        expect(command.args.slice(0, 4)).toEqual(["-n", "-u", "os-agent", "--"]);
        expect(command.args.slice(-3)).toEqual(["bash", "-c", "id"]);
    });

    it("에이전트 사용자로 띄우는 명령은 설치의 잠금이 있는 동안 기다렸다가 그 명령으로 바뀐다", () =>
    {
        const command = asUser("os-agent", "node", ["runner.mjs"]);
        const shell = command.args.slice(command.args.indexOf("--") + 1);

        expect(shell.slice(0, 2)).toEqual(["/bin/sh", "-c"]);
        expect(shell[2]).toContain(`while [ -e ${INSTALL_LOCK} ]`);
        expect(shell[2]).toContain('exec "$@"');
        expect(shell.slice(-2)).toEqual(["node", "runner.mjs"]);
    });
});

describe("Vercel Sandbox 를 세우는 값", () =>
{
    it("자리의 샌드박스는 옛 런타임(Amazon Linux)이 아니라 Vercel 의 universal 이미지(Ubuntu)로 세운다", () =>
    {
        const params = sandboxParams({ name: "os-test-1", vcpus: 2, tags: { app: "os-playground" }, ports: [9224] }, { region: "icn1" });

        expect(SANDBOX_IMAGE).toBe("vercel/sandbox/universal");
        expect(params).toMatchObject({ name: "os-test-1", image: SANDBOX_IMAGE, persistent: true, region: "icn1", ports: [9224], resources: { vcpus: 2 } });
        expect(params).not.toHaveProperty("runtime");
    });
});
