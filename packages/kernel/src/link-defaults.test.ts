import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { installWithConsent, setAppGrant } from "./app-consent";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { clearLinkDefault, linkDefaultsOf } from "./link-defaults";

/**
 * 「항상 이 앱으로 열기」 모아 보기. 기억은 DB 에 바로 적고(여는 경로는 `drive-links.test.ts` 가 확인한다), 앱 서버는 호출하지 않는다.
 */
let root = "";
let config: KernelConfig;

const manifest = (id: string, name: string) => ({ id, name, server: { url: "http://127.0.0.1:1/mcp" }, permissions: ["drive.open"], opens: [{ urls: ["https://*.defaults.example/*"], tool: "open_page" }] });

const remember = (key: string, appId: string, now: string, cfg: KernelConfig = config) =>
    cfg.store.saveLinkPreference(cfg.tenantId, { userId: LOCAL_USER.id, key, appId, now });

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-link-defaults-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    config = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    await ensureTenant(config);
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("「항상 이 앱으로 열기」 모아 보기", () =>
{
    it("선택한 기억을 링크의 호스트와 파일 형식으로 나눠 보이고, 앱의 이름과 지금 쓸 수 있는지를 함께 담는다", async () =>
    {
        await installWithConsent(manifest("defaults-app", "기본 앱 시험"), ["drive.open"], config);
        await remember("a.defaults.example", "defaults-app", "2026-11-06T01:00:00.000Z");
        await remember("type/application/pdf", "defaults-app", "2026-11-06T02:00:00.000Z");

        const rows = await linkDefaultsOf(config);

        expect(rows.map((row) => row.subject)).toEqual([{ kind: "host", host: "a.defaults.example" }, { kind: "type", mediaType: "application/pdf" }]);
        expect(rows.every((row) => row.appName === "기본 앱 시험" && row.usable)).toBe(true);
    });

    it("동의를 거뒀거나 앱을 삭제한 줄도 목록에 서되 쓸 수 없다고 표시하고, 삭제한 앱은 이름이 없다", async () =>
    {
        await installWithConsent(manifest("defaults-gone", "거둘 앱"), ["drive.open"], config);
        await remember("a.gone.example", "defaults-gone", "2026-11-06T03:00:00.000Z");
        await remember("removed.example", "never-installed", "2026-11-06T04:00:00.000Z");
        await setAppGrant("defaults-gone", [], config);

        const rows = await linkDefaultsOf(config);

        expect(rows.find((row) => row.appId === "defaults-gone")).toMatchObject({ appName: "거둘 앱", usable: false });
        expect(rows.find((row) => row.appId === "never-installed")).toMatchObject({ usable: false });
        expect(rows.find((row) => row.appId === "never-installed")?.appName).toBeUndefined();
    });

    it("삭제하면 그 줄만 빠지고, 다른 사람의 줄은 삭제하지 못하고 사람 없는 호출은 보지 못한다", async () =>
    {
        await remember("b.defaults.example", "defaults-app", "2026-11-06T05:00:00.000Z");

        const colleague = kernelFor(config.tenantId, { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name }, config);

        await config.store.ensureMember(config.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

        expect(await clearLinkDefault("b.defaults.example", colleague)).toBe(false);
        expect(await linkDefaultsOf(colleague)).toEqual([]);
        expect(await linkDefaultsOf({ ...config, principal: { kind: "system", via: "download" } })).toEqual([]);
        expect(await clearLinkDefault("b.defaults.example", config)).toBe(true);
        expect(await clearLinkDefault("b.defaults.example", config)).toBe(false);
        expect((await linkDefaultsOf(config)).map((row) => row.key)).not.toContain("b.defaults.example");
    });
});
