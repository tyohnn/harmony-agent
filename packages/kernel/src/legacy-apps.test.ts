import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, type Store } from "@os-playground/agents";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getApp, installApp, legacyAppsFile, listApps, uninstallApp } from "./apps";
import { kernelFor, LOCAL_TENANT, LOCAL_USER, localConfig, systemKernel, type KernelConfig } from "./config";
import { myInstallation } from "./installations";

/**
 * 설치한 앱의 자리(12단계까지는 조직마다 파일, 지금은 DB). 지난 파일은 처음 읽을 때 DB 로 옮긴다.
 *
 * ⚠ 옮기는 일은 파일 · Postgres DB 에서만 한다. 메모리 DB 를 `kind: "file"` 로 바꿔 끼워 파일 DB 를 흉내 낸다.
 */
const NEIGHBOR = "00000000-0000-4000-8000-000000000002";
const NEIGHBOR_OWNER = { kind: "person", userId: "00000000-0000-4000-8000-0000000000b2", role: "owner", name: "이웃" } as const;
let root = "";

const app = (id: string, name = id): Record<string, unknown> => ({ id, name, server: { url: `http://127.0.0.1:1/${id}/mcp` }, permissions: [] });

const persistent = (): Store => ({ ...memoryStore(), kind: "file" });

/** 조직의 소유자로 호출한 설정. 지난 파일은 조직의 것이라 처음 읽은 사람의 목록으로 옮긴다(2026-11-18) */
const configOf = (store: Store, tenantId: string = LOCAL_TENANT.id): KernelConfig =>
    tenantId === LOCAL_TENANT.id ? { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store } : { ...kernelFor(tenantId, NEIGHBOR_OWNER, localConfig({ PATH: process.env.PATH }, root)), store };

const writeLegacy = (tenantId: string, apps: ReadonlyArray<Record<string, unknown>>): string =>
{
    const file = legacyAppsFile(root, tenantId);

    mkdirSync(join(root, ".sessions"), { recursive: true });
    writeFileSync(file, `${JSON.stringify({ apps }, null, 4)}\n`);

    return file;
};

beforeEach(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-legacy-apps-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterEach(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("설치한 앱의 자리", () =>
{
    it("설치한 앱은 DB 에 남고, 같은 번호로 다시 설치하면 매니페스트만 바뀌며 턴은 처음 설치한 때를 따르고, 삭제하면 빠진다", async () =>
    {
        const config = configOf(memoryStore());

        await installApp(app("alpha"), config, new Date("2026-11-05T01:00:00.000Z"));
        await installApp(app("beta"), config, new Date("2026-11-05T02:00:00.000Z"));
        await installApp(app("alpha", "다시 설치한 알파"), config, new Date("2026-11-05T03:00:00.000Z"));

        expect((await listApps(config)).map((manifest) => [manifest.id, manifest.name])).toEqual([["alpha", "다시 설치한 알파"], ["beta", "beta"]]);
        expect((await myInstallation("alpha", config))?.installedAt).toBe("2026-11-05T01:00:00.000Z");
        expect(await uninstallApp("alpha", config)).toBe(true);
        expect(await uninstallApp("alpha", config)).toBe(false);
        expect(await getApp("alpha", config)).toBeUndefined();
    });

    it("지난 파일의 앱은 처음 읽을 때 적힌 차례대로 DB 로 옮기고, 파일은 .imported 를 붙여 남겨 삭제한 앱이 다시 살아나지 않는다", async () =>
    {
        const file = writeLegacy(LOCAL_TENANT.id, [app("zeta"), app("alpha"), { id: "Broken" }]);
        const config = configOf(persistent());

        expect((await listApps(config)).map((manifest) => manifest.id)).toEqual(["zeta", "alpha"]);
        expect(existsSync(file)).toBe(false);
        expect(existsSync(`${file}.imported`)).toBe(true);

        await uninstallApp("zeta", config);
        writeLegacy(LOCAL_TENANT.id, [app("zeta")]);

        expect((await listApps(config)).map((manifest) => manifest.id)).toEqual(["alpha"]);
    });

    it("DB 에 이미 있는 앱은 지난 파일이 덮지 않고, 다른 조직의 파일(apps.<조직>.json)은 그 조직의 DB 로만 옮긴다", async () =>
    {
        const store = persistent();
        const mine = configOf(store);
        const theirs = configOf(store, NEIGHBOR);

        await store.ensureTenant({ id: NEIGHBOR, name: "이웃 조직" });
        await store.ensureMember(NEIGHBOR, { userId: NEIGHBOR_OWNER.userId, role: "owner", name: NEIGHBOR_OWNER.name });
        await store.ensureTenant(LOCAL_TENANT);
        await store.ensureMember(LOCAL_TENANT.id, { userId: LOCAL_USER.id, role: "owner", name: LOCAL_USER.name });
        await store.saveAppInstallation(LOCAL_TENANT.id, LOCAL_USER.id, { manifest: { id: "alpha", name: "DB 의 알파", server: { url: "http://127.0.0.1:1/alpha/mcp" }, permissions: [] }, now: "2026-11-05T00:00:00.000Z" });
        writeLegacy(LOCAL_TENANT.id, [app("alpha", "파일의 알파"), app("beta")]);
        writeLegacy(NEIGHBOR, [app("gamma")]);

        expect((await getApp("alpha", mine))?.name).toBe("DB 의 알파");
        expect((await listApps(mine)).map((manifest) => manifest.id)).toEqual(["alpha", "beta"]);
        expect((await listApps(theirs)).map((manifest) => manifest.id)).toEqual(["gamma"]);
        expect(existsSync(join(root, ".sessions", `apps.${NEIGHBOR}.json.imported`))).toBe(true);
    });

    it("메모리 DB 는 지난 파일을 옮기지 않는다(테스트가 저장소의 .sessions 를 읽거나 옮기지 않는다)", async () =>
    {
        const file = writeLegacy(LOCAL_TENANT.id, [app("alpha")]);
        const config = configOf(memoryStore());

        expect(await listApps(config)).toEqual([]);
        expect(existsSync(file)).toBe(true);
    });
});
