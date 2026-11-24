import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import config from "../pr-check.config.mjs";
import { declaredPorts } from "./ports.mjs";
import { repoRoot } from "./context.mjs";

describe("e2e 가 띄우는 서버의 포트", () =>
{
    it("ports.ts 의 기본 포트와 그 포트에 더한 자리를 모두 읽는다", () =>
    {
        const source = [
            'export const E2E_PORT = Number(process.env.E2E_PORT ?? "3801");',
            'export const SAMPLE_APP_PORT = Number(process.env.E2E_APP_PORT ?? String(E2E_PORT + 19));',
            "export const SHELL_PORT = E2E_PORT + 1;",
            'export const FAKE_GITHUB_INSTALLATION = 77001;',
        ].join("\n");

        assert.deepEqual(declaredPorts(source), [3801, 3802, 3820]);
    });

    it("pr:check 는 앱의 e2e 가 띄우는 서버의 포트가 모두 비어 있을 때만 시작한다 — 지난 실행의 가짜 깃허브가 남으면 이번 실행의 키와 어긋나 저장소 목록이 빈다", () =>
    {
        for (const [name, app] of Object.entries(config.e2e.apps))
        {
            const declared = declaredPorts(readFileSync(join(repoRoot, app.dir, "e2e/ports.ts"), "utf8"));

            assert.deepEqual([...app.ports].sort((a, b) => a - b), declared, `${name} 의 ports`);
        }
    });
});
