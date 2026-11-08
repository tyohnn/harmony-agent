import { describe, expect, it } from "vitest";

import { asUser } from "./vercel-sandbox";

/**
 * 샌드박스 포트의 Vercel Sandbox 구현에서 다른 사용자로 돌리는 명령. 진짜 샌드박스에서 돈 것은 `docs/findings.md` 의 「자리마다의 샌드박스」에 적었다.
 */
describe("다른 사용자로 돌리는 샌드박스 명령", () =>
{
    it("환경의 값은 명령줄에 싣지 않고 이름만 sudo 에 넘겨, 차례의 열쇠가 명령 기록과 cmdline 에 남지 않는다", () =>
    {
        const command = asUser("os-agent", "node", ["/vercel/sandbox/.runner/runner.mjs"], { ANTHROPIC_AUTH_TOKEN: "대리-열쇠", HOME: "/home/os-agent" });

        expect(command).toEqual({ cmd: "sudo", args: ["--preserve-env=ANTHROPIC_AUTH_TOKEN,HOME", "-n", "-u", "os-agent", "--", "node", "/vercel/sandbox/.runner/runner.mjs"] });
        expect(JSON.stringify(command)).not.toContain("대리-열쇠");
    });

    it("환경이 없으면 sudo 에 이을 이름도 넘기지 않는다", () =>
    {
        expect(asUser("os-agent", "bash", ["-c", "id"])).toEqual({ cmd: "sudo", args: ["-n", "-u", "os-agent", "--", "bash", "-c", "id"] });
    });
});
