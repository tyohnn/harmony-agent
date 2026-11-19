import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appTurn } from "./app-turn";
import { installApp, listApps } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import type { RunContext } from "./run";
import { droppedAppsOf, seatLoad } from "./seat-load";
import { withSessionCredentials } from "./session-spec";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";

/**
 * 에이전트 정의의 앱(2026-11-18). 배포된 에이전트의 세션은 에이전트 정의에 적힌 앱 가운데 조직이 설치한 것만 싣고, 에이전트 정의에 적혔지만 설치하지 않은 앱과 연결하지 않은 앱은 빼고
 * 그 이유를 돌려준다(턴은 서버 기록에 남긴다). 앱 칸이 없는 옛 에이전트 정의는 설치한 앱을 모두 싣는다.
 *
 * ⚠ 지켜지는 앱은 시험 앱 서버(`testing/oauth-app.ts`)이고 연결하지 않았다. 지켜지지 않는 앱은 같은 서버의 열린 길(`/plain`)이다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const saved = process.env.KERNEL_VAULT_KEY;
let root = "";
let config: KernelConfig;
let server: OAuthApp;
let agentId = "";

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal });

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-definition-apps-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    server = await startOAuthApp();
    agentId = await hireInLedger(config, "카피");

    for (const manifest of [
        { id: "secure-app", name: "지켜지는 앱", server: { url: server.url }, permissions: [] },
        { id: "open-app", name: "열린 앱", server: { url: `${server.base}/plain` }, permissions: [] },
        { id: "notion", name: "노션", server: { url: `${server.base}/plain` }, permissions: [] },
    ])
    {
        await installApp(manifest, config);
    }
});

afterAll(async () =>
{
    await server.close();
    rmSync(root, { recursive: true, force: true });

    if (saved === undefined)
    {
        delete process.env.KERNEL_VAULT_KEY;
    }
    else
    {
        process.env.KERNEL_VAULT_KEY = saved;
    }
});

describe("세션이 싣는 정의의 앱", () =>
{
    it("세션은 정의에 적힌 앱만 싣고, 조직이 설치하지 않았거나 연결하지 않은 앱은 빼고 그 이유를 알린다", async () =>
    {
        const sessionId = await sessionInLedger(config, agentId);
        const load = await seatLoad(sessionId, { id: agentId, definitionSkills: [], definitionApps: ["secure-app", "open-app", "linear"] }, await listApps(config), config);
        const turn = await appTurn(load.apps, sessionId, context(), await withSessionCredentials(sessionId, config));

        expect(load.apps.map((app) => app.id).sort()).toEqual(["open-app", "secure-app"]);
        expect(Object.keys(turn.servers)).toEqual(["open-app"]);
        expect(droppedAppsOf(load, turn)).toEqual([{ appId: "linear", reason: "not-installed" }, { appId: "secure-app", reason: "not-connected" }]);
    });

    it("앱 칸이 없는 옛 정의의 세션은 지금까지처럼 설치한 앱을 모두 싣고, 빈 목록을 적은 정의는 앱을 싣지 않는다", async () =>
    {
        const sessionId = await sessionInLedger(config, agentId);
        const old = await seatLoad(sessionId, { id: agentId, definitionSkills: [] }, await listApps(config), config);
        const none = await seatLoad(sessionId, { id: agentId, definitionSkills: [], definitionApps: [] }, await listApps(config), config);

        expect(old.apps.map((app) => app.id).sort()).toEqual(["notion", "open-app", "secure-app"]);
        expect(old.droppedApps).toEqual([]);
        expect(none.apps).toEqual([]);
    });
});
