import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { addCustomConnector, uploadPlugin } from "./added-apps";
import { appSkills } from "./app-skills";
import { skillPlugins } from "./app-bundles";
import { grantedPermissions } from "./app-consent";
import { installApp } from "./apps";
import { ensureTenant, kernelEnv, kernelFor, LOCAL_TENANT, type KernelConfig } from "./config";
import { myInstallation } from "./installations";
import { installKinds } from "./org-apps";

/**
 * 사람이 스토어 밖에서 직접 더하는 두 길(2026-11-18): 플러그인 업로드(zip)와 커스텀 커넥터. ZIP 과 MCP 서버는 이 테스트가 짓는다.
 */
let root = "";
let server: Server;
let base = "";

const person = async (): Promise<KernelConfig> =>
{
    const config = kernelFor(LOCAL_TENANT.id, { kind: "person", userId: crypto.randomUUID(), role: "member", name: "사람" }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

    await ensureTenant(config);
    await config.store.ensureMember(config.tenantId, { userId: config.principal.kind === "person" ? config.principal.userId : "", role: "member", name: "사람" });

    return config;
};

const zip = (appId: string, permissions: ReadonlyArray<string> = ["conversation.read"]): Uint8Array => zipSync({
    [`${appId}/plugin.json`]: strToU8(JSON.stringify({ name: appId, version: "1.0.0", extensions: { "os-playground": { displayName: "할 일 카드", permissions } } })),
    [`${appId}/mcp.json`]: strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url: `https://${appId}.example.com/mcp` } } })),
    [`${appId}/skills/tidy/SKILL.md`]: strToU8("---\nname: tidy\ndescription: 카드를 정리해요.\n---\n\n끝낸 카드를 삭제해요.\n"),
});

const tag = (): string => `p${crypto.randomUUID().slice(0, 8)}`;

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-added-apps-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    // 지켜지는 서버(/protected)는 401, 나머지는 200 으로 답한다
    server = createServer((request, response) =>
    {
        response.writeHead((request.url ?? "").startsWith("/protected") ? 401 : 200, { "content-type": "application/json" });
        response.end("{}");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () =>
{
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
});

describe("플러그인 업로드(zip)", () =>
{
    it("권한을 받지 않으면 추가하지 않고 무엇이 들었는지만 돌려주고, 받으면 그 사람의 줄로 서고 켠 권한만 갖는다", async () =>
    {
        const config = await person();
        const appId = tag();

        expect(await uploadPlugin(zip(appId, ["conversation.read", "notify"]), undefined, config)).toEqual({ ok: true, installed: false, preview: { appId, name: "할 일 카드", permissions: ["conversation.read", "notify"], skills: 1 } });
        expect(await myInstallation(appId, config)).toBeUndefined();

        expect(await uploadPlugin(zip(appId, ["conversation.read", "notify"]), ["notify"], config)).toMatchObject({ ok: true, installed: true });
        expect((await myInstallation(appId, config))?.source).toMatchObject({ kind: "upload", read: { appId }, skillFiles: { "skills/tidy/SKILL.md": expect.stringContaining("끝낸 카드") } });
        expect(await grantedPermissions({ id: appId, permissions: ["conversation.read", "notify"] }, config)).toEqual(["notify"]);
        expect((await installKinds(config))[appId]).toBe("upload");
    });

    it("올린 플러그인의 스킬은 그 사람의 앱 목록에 서고 턴에 플러그인 폴더로 실린다", async () =>
    {
        const config = await person();
        const appId = tag();

        await uploadPlugin(zip(appId), [], config);

        const app = await myInstallation(appId, config);

        expect((await appSkills(config))[appId]).toEqual([{ name: "tidy", description: "카드를 정리해요." }]);
        expect(app === undefined ? undefined : (await skillPlugins([{ ...app.manifest, server: { url: `https://${appId}.example.com/mcp` }, permissions: [] }], config)).names).toEqual([`${appId}:tidy`]);
    });

    it("ZIP 이 아니거나 패키지에 고칠 곳이 있으면 400 이고, 같은 번호의 스토어 앱이 있으면 덮지 않고 그 앱의 이름을 단 409 지만 직접 더한 앱은 바꾼다 — 사람은 앱 번호를 모른다", async () =>
    {
        const config = await person();
        const appId = tag();

        expect(await uploadPlugin(new Uint8Array([1, 2, 3]), [], config)).toMatchObject({ ok: false, status: 400 });
        expect(await uploadPlugin(zipSync({ "plugin.json": strToU8("{}") }), [], config)).toMatchObject({ ok: false, status: 400, issues: expect.any(Array) });

        await installApp({ id: appId, name: "스토어 앱", server: { url: "https://other.example.com/mcp" }, permissions: [] }, config, new Date(), { kind: "listing", listingId: "l-1", versionId: "v-1" });

        expect(await uploadPlugin(zip(appId), [], config)).toMatchObject({ ok: false, status: 409, reason: "이미 같은 앱이 있어요: 스토어 앱. 그 앱을 삭제한 뒤 올려 주세요." });

        const mine = tag();

        await installApp({ id: mine, name: "붙여 넣은 앱", server: { url: "https://other.example.com/mcp" }, permissions: [] }, config);

        expect(await uploadPlugin(zip(mine), [], config)).toMatchObject({ ok: true, installed: true });
        expect((await myInstallation(mine, config))?.source?.kind).toBe("upload");
    });
});

describe("커스텀 커넥터", () =>
{
    it("원격 MCP 주소로 권한 없는 앱을 그 사람의 줄에 세우고, 서버가 401 이면 인증을 로그인으로 돌려준다", async () =>
    {
        const config = await person();
        const added = await addCustomConnector({ url: `${base}/protected/mcp`, name: "내 서버" }, config, new Date(), () => "ab12");

        expect(added).toEqual({ ok: true, appId: "custom", auth: "oauth" });
        expect(await myInstallation("custom", config)).toMatchObject({ manifest: { name: "내 서버", server: { url: `${base}/protected/mcp` }, permissions: [] }, source: { kind: "custom", url: `${base}/protected/mcp` } });
    });

    it("연결이 필요 없는 서버는 none 이고 닿지 않으면 unknown 이며, 둘 다 추가는 한다. 같은 주소를 다시 더하면 꼬리를 붙인 번호로 하나 더 선다", async () =>
    {
        const config = await person();

        expect(await addCustomConnector({ url: `${base}/open/mcp` }, config, new Date(), () => "ab12")).toEqual({ ok: true, appId: "custom", auth: "none" });
        expect(await addCustomConnector({ url: "http://127.0.0.1:1/mcp" }, config, new Date(), () => "cd34")).toEqual({ ok: true, appId: "custom-cd34", auth: "unknown" });
        expect((await installKinds(config))["custom-cd34"]).toBe("custom");
    });

    it("https(루프백은 http)가 아닌 주소는 400 이고 아무것도 세우지 않는다", async () =>
    {
        const config = await person();

        expect(await addCustomConnector({ url: "http://example.com/mcp" }, config)).toMatchObject({ ok: false, status: 400 });
        expect(await installKinds(config)).toEqual({});
    });
});
