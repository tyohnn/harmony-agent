import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appConnection } from "./app-auth/connect";
import { bearerFor } from "./app-auth/credentials";
import { getApp, installApp, uninstallApp } from "./apps";
import { kernelEnv, kernelFor, LOCAL_OWNER, LOCAL_TENANT, LOCAL_USER } from "./config";
import { installConnector, storeConnectors } from "./connector-installs";
import { ensureCatalog } from "./connectors";
import { sealRetiredKey } from "./testing/sealed-login";

/**
 * 커넥터의 연결은 로그인 하나다(2026-11-18, `docs/decisions/2026-11-18-커넥터는-원격-MCP-이고-연결은-로그인-하나다.md`). `connectors.test.ts` 에서 나눴다.
 * 앱 서버는 무엇을 물어도 401 을 주는 작은 서버다(시스템 경계의 가짜 수신기).
 */
const TEST_KEY = Buffer.alloc(32, 9).toString("base64");
const saved = { key: process.env.KERNEL_VAULT_KEY };

let root = "";
let server: HttpServer;
let base = "";

const tag = (): string => crypto.randomUUID().slice(0, 8);

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-connector-login-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.KERNEL_VAULT_KEY = TEST_KEY;
    server = createServer((_request, response) => void response.writeHead(401, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` }).end());
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () =>
{
    await new Promise((resolve) => server.close(resolve));
    rmSync(root, { recursive: true, force: true });

    if (saved.key === undefined)
    {
        delete process.env.KERNEL_VAULT_KEY;
    }
    else
    {
        process.env.KERNEL_VAULT_KEY = saved.key;
    }
});

describe("커넥터의 연결은 로그인 하나다(2026-11-18)", () =>
{
    it("운영 카탈로그의 커넥터로 설치한 앱은 서버를 두드리지 않고 지켜지는 것으로 서며, 연결 방식은 로그인 하나다", async () =>
    {
        const config = kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

        await ensureCatalog(config);
        await uninstallApp("sentry", config);
        await installConnector("sentry", {}, config);
        const app = await getApp("sentry", config);

        expect(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config)).toMatchObject({ state: "not-connected", protected: true, methods: ["oauth"] });
        expect((await storeConnectors(config)).every((row) => row.methods.every((method) => method === "oauth"))).toBe(true);
        await uninstallApp("sentry", config);
    });

    it("키로 맺은 줄은 「다시 연결(key-retired)」이고 그 키를 Authorization 에 싣지 않으며, 연결하기는 로그인 하나다", async () =>
    {
        const config = kernelFor(LOCAL_TENANT.id, LOCAL_OWNER, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));
        const slug = `k-${tag()}`;
        const url = `${base}/protected/${slug}/mcp`;

        await installApp({ id: slug, name: "키 앱", server: { url }, permissions: [] }, config);
        await sealRetiredKey(slug, "lin_api_123", url, config);

        const app = await getApp(slug, config);

        expect(app === undefined ? undefined : await bearerFor(app, config)).toEqual({ kind: "reconnect", reason: "key-retired" });
        expect(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config)).toMatchObject({ state: "needs-reconnect", reason: "key-retired", protected: true, methods: ["oauth"] });
        expect(JSON.stringify(app === undefined ? undefined : await appConnection(app, `person:${LOCAL_USER.id}`, config))).not.toContain("lin_api_123");
        await uninstallApp(slug, config);
    });
});
