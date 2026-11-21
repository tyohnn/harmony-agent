import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { blankConfig, harmonyConfig, memoryStore, withToolEnabled } from "@os-playground/agents";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { installApp } from "./apps";
import { ensureTenant, localConfig, type KernelConfig } from "./config";
import { appCatalog, deploymentToolsView, setDeploymentToolPermissions, type DeploymentToolsView } from "./deployment-tools";
import { changeToolPermissions } from "./tool-permissions";
import { startOAuthApp, type OAuthApp } from "./testing/oauth-app";

/**
 * 앱 카드와 고용한 에이전트의 「도구 권한」 탭(2026-11-18). 앱 서버는 토큰 없이도 열리는 시험 앱 서버(`mixed`)이고 도구는 `list_cards`(읽기) · `add_card`(쓰기) 들이다.
 */
const NOW = new Date("2026-11-18T00:00:00.000Z");
const saved = process.env.KERNEL_VAULT_KEY;
let root = "";
let config: KernelConfig;
let other: KernelConfig;
let server: OAuthApp;

/** 이 에이전트 정의로 고용한 에이전트 하나를 세운다. 주인은 설정의 사람이다(2026-11-20) */
const deploy = async (definition = blankConfig("카피"), at: KernelConfig = config): Promise<string> =>
{
    await ensureTenant(at);

    const owner = at.principal.kind === "person" ? at.principal.userId : "";
    const agent = await at.store.createAgent(at.tenantId, { id: randomUUID(), config: definition, now: NOW.toISOString(), createdBy: owner });
    const memory = await at.store.createMemoryStore(at.tenantId, { id: randomUUID(), name: definition.name, createdAt: NOW.toISOString() });

    return (await at.store.hire(at.tenantId, { id: randomUUID(), agentId: agent.id, name: definition.name, home: "/homes/x", memoryStoreId: memory.id, hiredAt: NOW.toISOString(), hiredBy: owner }))?.id ?? "";
};

/** 탭의 값. 하모니(`managed`)가 아닌 고용한 에이전트만 재므로 그 갈래는 없는 것으로 본다 */
const viewOf = async (id: string, at: KernelConfig = config): Promise<DeploymentToolsView | undefined> =>
{
    const view = await deploymentToolsView(id, at);

    return view === "managed" ? undefined : view;
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-deployment-tools-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = Buffer.alloc(32, 7).toString("base64");
    const store = memoryStore();

    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store };
    other = { ...config, tenantId: "00000000-0000-4000-8000-0000000000b2" };
    server = await startOAuthApp({ mixed: true, era: "modern" });
    await installApp({ id: "cards", name: "카드", server: { url: server.url }, permissions: [] }, config);
    await installApp({ id: "board", name: "보드", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, config);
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

describe("앱 카드", () =>
{
    it("설치한 앱마다 이름과 그 앱이 모델에 내놓는 도구의 이름(읽기인지)을 싣고, 화면만 호출하는 도구는 빼며, 앱 서버에 닿지 않으면 도구를 비우고 읽지 못했다고 알린다", async () =>
    {
        const rows = await appCatalog(config);

        const cards = rows.find((row) => row.appId === "cards");

        expect(cards).toMatchObject({ name: "카드", toolsRead: true, skills: [] });
        expect(cards?.tools).toEqual(expect.arrayContaining([{ name: "list_cards", readOnly: true }, { name: "add_card", readOnly: false }]));
        expect(cards?.tools.map((tool) => tool.name)).not.toContain("secret_tool");
        expect(rows.find((row) => row.appId === "board")).toMatchObject({ name: "보드", toolsRead: false, tools: [] });
    });
});

describe("고용한 에이전트의 「도구 권한」 탭", () =>
{
    it("기본 제공 도구 여섯과 에이전트 정의에 적힌 설치한 앱마다 한 장을 싣고, 앱에는 조직의 정책(상한)을 함께 싣는다. 설치하지 않은 앱은 빠졌다고 알린다", async () =>
    {
        const id = await deploy({ ...withToolEnabled(blankConfig("카피"), "bash", false), apps: ["cards", "linear"] });

        await changeToolPermissions("cards", [{ tool: "add_card", policy: "block" }], config, NOW);

        const view = await viewOf(id);

        expect(view?.builtin).toHaveLength(6);
        expect(view?.builtin.find((tool) => tool.name === "bash")).toMatchObject({ enabled: false });
        expect(view?.apps.map((app) => [app.appId, app.policies])).toEqual([["cards", { add_card: "block" }]]);
        expect(view?.missing).toEqual(["linear"]);
        expect(view).toMatchObject({ permissions: {}, editable: true });

        await changeToolPermissions("cards", [{ tool: "add_card" }], config, NOW);
    });

    it("앱 칸이 없는 옛 에이전트 정의는 설치한 앱 모두를 싣는다 — 세션이 싣는 앱과 같다", async () =>
    {
        const view = await viewOf(await deploy());

        expect(view?.apps.map((app) => app.appId).sort()).toEqual(["board", "cards"]);
    });

    it("바꾸면 통째로 저장되고 다시 읽으면 그 값이다", async () =>
    {
        const id = await deploy({ ...blankConfig("카피"), apps: ["cards"] });
        const permissions = { builtin: { bash: "always_ask" as const }, apps: { cards: { tools: { add_card: "off" as const } } } };

        expect(await setDeploymentToolPermissions(id, permissions, config, NOW)).toMatchObject({ toolPermissions: permissions });
        expect((await viewOf(id))?.permissions).toEqual(permissions);
    });

    it("하모니는 도구 권한을 갖지 않는다 — 읽기도 바꾸기도 managed 이고 하모니의 내부 줄(agent_instance)에 권한이 적히지 않는다", async () =>
    {
        const id = await deploy(harmonyConfig());

        expect(await setDeploymentToolPermissions(id, { builtin: { bash: "off" } }, config, NOW)).toBe("managed");
        expect(await deploymentToolsView(id, config)).toBe("managed");
        expect((await config.store.getAgentInstance(config.tenantId, id))?.toolPermissions).toBeUndefined();
    });

    it("보관한 고용한 에이전트는 바꾸지 못하고 보기만 한다", async () =>
    {
        const id = await deploy();

        await config.store.updateAgentInstance(config.tenantId, id, { status: "archived" }, NOW.toISOString());

        expect(await setDeploymentToolPermissions(id, { builtin: { bash: "off" } }, config, NOW)).toBe("archived");
        expect(await deploymentToolsView(id, config)).toMatchObject({ editable: false });
    });

    it("모르는 기본 제공 도구나 상한을 넘는 값은 받지 않는다", async () =>
    {
        expect(await setDeploymentToolPermissions(await deploy(), { builtin: { glob: "off" } }, config, NOW)).toBe("invalid");
    });

    it("두 조직: 다른 조직의 고용한 에이전트는 보지도 바꾸지도 못하고 없는 것으로 답한다", async () =>
    {
        const id = await deploy();

        expect(await deploymentToolsView(id, other)).toBeUndefined();
        expect(await setDeploymentToolPermissions(id, { builtin: { bash: "off" } }, other, NOW)).toBeUndefined();
        expect((await config.store.getAgentInstance(config.tenantId, id))?.toolPermissions).toBeUndefined();
    });
});
