import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { blankEnvironmentDraft, defaultEnvironmentDraft, memoryStore, specOf, type AppCredentialAccess } from "@os-playground/agents";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { finishAppConnect, startAppConnect } from "./app-auth/connect";
import { appTurn } from "./app-turn";
import { installApp } from "./apps";
import { LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { createEnvironment, defaultEnvironmentOf } from "./environments";
import type { RunContext } from "./run";
import { withDeploymentCredentials, withSessionCredentials } from "./session-spec";
import { hireInLedger, sessionInLedger } from "./testing/fixtures";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";
import { callWidgetTool } from "./widget-calls";

/**
 * 환경의 「앱 자격 증명」(`computer.app_credentials`)을 지킨다. 세션이 실행되는 설정이 선택한 앱만 쓰면, 그 앱들의 토큰만 모델 길(실물 턴의
 * `mcpServers` 머리)과 화면 길(커널의 MCP 클라이언트)에 싣고, 빠진 지켜지는 앱은 연결하지 않은 앱과 같은 길로 다룬다.
 *
 * ⚠ 지켜지는 앱은 시험 앱 서버(`testing/oauth-app.ts`)이고, 지켜지지 않는 앱은 같은 서버의 열린 길(`/plain`)이다.
 */
const TEST_KEY = Buffer.alloc(32, 7).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY, publicUrl: process.env.OS_PUBLIC_URL };
let root = "";
let config: KernelConfig;
let server: OAuthApp | undefined;

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, askQuestion: async () => undefined, signal: new AbortController().signal });

const manifests = (app: OAuthApp) => [
    { id: "secure-app", name: "지켜지는 앱", server: { url: app.url }, permissions: [] },
    { id: "open-app", name: "열린 앱", server: { url: `${app.base}/plain` }, permissions: [] },
] as const;

/** 지켜지는 앱을 연결한다. 사람의 브라우저 대신 인가 주소를 호출하고 넘겨받은 콜백을 커널에 준다 */
const connectSecure = async (): Promise<void> =>
{
    const started = await startAppConnect("secure-app", {}, config);

    if (!started.ok)
    {
        throw new Error(`연결을 시작하지 못했다: ${started.reason}`);
    }

    const location = (await fetch(started.authorizationUrl, { redirect: "manual" })).headers.get("location") ?? "";

    await finishAppConnect("secure-app", Object.fromEntries(new URL(location).searchParams), config);
};

/** 금고 줄이 이것인 환경에서 연(고용한 에이전트 없는) 세션 */
const sessionIn = async (access: AppCredentialAccess): Promise<string> =>
{
    const made = await createEnvironment({ ...blankEnvironmentDraft(), name: "금고 줄", config: defaultEnvironmentDraft().config, computer: { ...blankEnvironmentDraft().computer, app_credentials: access } }, config);

    if (made.kind !== "saved")
    {
        throw new Error("환경을 만들지 못했다");
    }

    const header = { kind: "header", version: 1, prompt: "p", model: "m", recordedAt: "2026-11-05T00:00:00.000Z", sdkVersion: "0" } as const;

    return (await config.store.createSession({ id: randomUUID(), tenantId: config.tenantId, header, createdAt: "2026-11-05T00:00:00.000Z", environmentId: made.environment.id })).id;
};

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-credential-scope-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
});

beforeEach(async () =>
{
    process.env.OS_PUBLIC_URL = "http://127.0.0.1:3800";
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    server = await startOAuthApp();

    for (const manifest of manifests(server))
    {
        await installApp(manifest, config);
    }

    await connectSecure();
});

afterEach(async () =>
{
    await server?.close();
    server = undefined;
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });

    for (const [name, value] of [["KERNEL_VAULT_KEY", saved.key], ["OS_PUBLIC_URL", saved.publicUrl]] as const)
    {
        if (value === undefined)
        {
            delete process.env[name];
        }
        else
        {
            process.env[name] = value;
        }
    }
});

describe("환경의 앱 자격 증명", () =>
{
    it("세션이 실행되는 환경이 선택한 앱만 쓰면 그 앱의 토큰만 모델 길에 싣고, 빠진 지켜지는 앱은 연결하지 않은 앱처럼 넘기지 않으며, 지켜지지 않는 앱은 그대로 넘긴다", async () =>
    {
        const app = server as OAuthApp;
        const listed = await withSessionCredentials(await sessionIn({ type: "listed", app_ids: ["secure-app"] }), config);
        const none = await withSessionCredentials(await sessionIn({ type: "listed", app_ids: [] }), config);
        const allowed = await appTurn(manifests(app), "s1", context(), listed);
        const withheld = await appTurn(manifests(app), "s2", context(), none);

        expect(allowed.servers["secure-app"]?.headers?.Authorization).toMatch(/^Bearer at_/);
        expect(Object.keys(allowed.servers).sort()).toEqual(["open-app", "secure-app"]);
        expect(Object.keys(withheld.servers)).toEqual(["open-app"]);
        expect(withheld.servers["open-app"]?.headers?.Authorization).toBeUndefined();
    });

    it("화면 길도 세션이 실행되는 환경을 따른다: 빠진 지켜지는 앱의 화면 도구는 연결부터 하라는 답을 받고, 토큰을 앱 서버에 보내지 않는다", async () =>
    {
        const app = server as OAuthApp;
        const sent = app.records.mcp.length;
        const withheld = await sessionIn({ type: "listed", app_ids: ["open-app"] });

        expect(await callWidgetTool("secure-app", "list_cards", {}, { sessionId: withheld }, config)).toEqual({ ok: false, reason: "auth-required" });
        expect(app.records.mcp.slice(sent).every((request) => request.authorization === undefined)).toBe(true);
        expect((await callWidgetTool("secure-app", "list_cards", {}, { sessionId: await sessionIn({ type: "all" }) }, config)).ok).toBe(true);
        expect(await config.store.getAppCredential(config.tenantId, "secure-app", `person:${LOCAL_USER.id}`)).toMatchObject({ status: "connected" });
    });

    it("고용한 에이전트의 세션은 그 고용한 에이전트의 컴퓨터가 뜬 설정의 금고 줄을 따르고, 고용한 에이전트 없는 세션은 연 사람의 기본 환경(모든 앱)을 따르며, 없는 세션은 어느 토큰도 쓰지 않는다", async () =>
    {
        const deployment = await hireInLedger(config, "비서");
        const environment = await defaultEnvironmentOf(config);
        const spec = specOf(environment);

        await config.store.updateAgentInstance(config.tenantId, deployment, { environmentId: environment.id }, "2026-11-05T00:00:00.000Z");

        await config.store.saveComputer(config.tenantId, {
            deploymentId: deployment,
            environmentId: environment.id,
            host: "local",
            location: "/homes/비서",
            status: "running",
            spec: { ...spec, computer: { ...spec.computer, app_credentials: { type: "listed", app_ids: [] } } },
            bootedAt: "2026-11-05T00:00:00.000Z",
            updatedAt: "2026-11-05T00:00:00.000Z",
        });

        expect((await withSessionCredentials(await sessionInLedger(config, deployment), config)).appCredentials).toEqual({ type: "listed", app_ids: [] });
        expect((await withDeploymentCredentials(deployment, config)).appCredentials).toEqual({ type: "listed", app_ids: [] });
        expect((await withSessionCredentials(await sessionInLedger(config), config)).appCredentials).toEqual({ type: "all" });
        expect((await withSessionCredentials("00000000-0000-4000-8000-00000000dead", config)).appCredentials).toEqual({ type: "listed", app_ids: [] });
    });
});
