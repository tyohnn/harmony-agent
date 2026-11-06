import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { appTurn } from "./app-turn";
import { installApp, listApps } from "./apps";
import { localConfig, type KernelConfig } from "./config";
import { installConnector } from "./connector-installs";
import { registerConnector, savePublisherProfile } from "./connectors";
import type { RunContext } from "./run";

/**
 * 실물 차례가 커넥터의 연결을 싣는 법(2026-11-06). 커넥터에서 온 앱 서버는 도구 검색 뒤로 미루고, 같은 커넥터의 연결이 여럿이면
 * 차례 앞에 연결 목록을 붙인다. 커넥터는 닿지 않는 로컬 주소에 등록해 바깥에 닿지 않고, 인증이 없어 연결하지 않아도 차례에 실린다.
 */
let root = "";
let config: KernelConfig;

const context = (): RunContext => ({ prompt: "p", cwd: root, emit: () => undefined, ask: async () => "deny" as const, signal: new AbortController().signal });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-turn-connections-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

beforeEach(async () =>
{
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    await savePublisherProfile({ displayName: "개발자" }, config);
    await registerConnector({ url: "http://127.0.0.1:1/mcp", name: "카드 보드", slug: "board" }, config);
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("차례에 싣는 커넥터의 연결", () =>
{
    it("커넥터에서 온 앱 서버는 도구 검색 뒤로 미루고, 붙여 넣은 사설 앱은 지금처럼 바로 싣는다", async () =>
    {
        await installConnector("board", {}, config);
        await installApp({ id: "cards", name: "카드", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, config);

        const turn = await appTurn(await listApps(config), "s1", context(), config);

        expect(turn.servers["board"]?.alwaysLoad).toBe(false);
        expect(turn.servers["cards"]?.alwaysLoad).toBe(true);
        expect(turn.note).toBeUndefined();
    });

    it("같은 커넥터의 연결이 둘 이상이면 차례 앞에 연결마다 서버 이름과 앱 이름 한 줄을 붙인다", async () =>
    {
        await installConnector("board", {}, config);

        const second = await installConnector("board", { label: "개인" }, config, new Date(Date.now() + 1000));
        const appId = second.ok ? second.appId : "";
        const turn = await appTurn(await listApps(config), "s1", context(), config);

        expect(new Set(Object.keys(turn.servers))).toEqual(new Set(["board", appId]));
        expect(turn.note).toContain(`- board: 카드 보드\n- ${appId}: 카드 보드 · 개인`);
    });
});
