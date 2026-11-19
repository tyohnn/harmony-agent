import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ENTRY_EXPANDED_LIMIT, installOwnVersion, myBundles, skillPlugins, TOTAL_EXPANDED_LIMIT, unzipBundle, uploadBundle, ZIP_LIMIT } from "./app-bundles";
import { getApp, uninstallApp } from "./apps";
import { ensureTenant, kernelEnv, kernelFor, LOCAL_TENANT, type KernelConfig } from "./config";
import { savePublisherProfile } from "./connectors";
import { myInstallation } from "./installations";

/**
 * 앱 패키지와 버전(7c-2). ZIP 은 이 테스트가 짓는다.
 */
let root = "";

const tag = (): string => crypto.randomUUID().slice(0, 8);

const person = (name: string): KernelConfig =>
    kernelFor(LOCAL_TENANT.id, { kind: "person", userId: crypto.randomUUID(), role: "owner", name }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

const developer = async (): Promise<KernelConfig> =>
{
    const config = person("개발자");

    // ⚠ 앱은 그 조직의 사람만 추가한다(2026-11-18)
    await ensureTenant(config);
    await config.store.ensureMember(config.tenantId, { userId: config.principal.kind === "person" ? config.principal.userId : "", role: "owner", name: "개발자" });
    await savePublisherProfile({ displayName: "개발자" }, config);

    return config;
};

const zip = (appId: string, extra: Record<string, string> = {}, url = `https://${appId}.example.com/mcp`): Uint8Array => zipSync({
    [`${appId}/plugin.json`]: strToU8(JSON.stringify({ name: appId, version: "1.0.0", extensions: { "os-playground": { displayName: "할 일 카드", permissions: ["conversation.read"], supportEmail: "help@example.com" } } })),
    [`${appId}/mcp.json`]: strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url } } })),
    [`${appId}/skills/tidy/SKILL.md`]: strToU8("---\nname: tidy\ndescription: 카드를 정리해요.\n---\n\n끝낸 카드를 삭제해요.\n"),
    [`${appId}/assets/logo.png`]: new Uint8Array([137, 80, 78, 71]),
    ...Object.fromEntries(Object.entries(extra).map(([path, body]) => [`${appId}/${path}`, strToU8(body)])),
});

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-bundles-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("ZIP 풀기", () =>
{
    it("글 파일만 풀어 읽고 그림은 이름만 둔다", () =>
    {
        const unzipped = unzipBundle(zip("a-cards"));

        expect(unzipped.ok ? [...unzipped.files.keys()].sort() : []).toEqual(["a-cards/assets/logo.png", "a-cards/mcp.json", "a-cards/plugin.json", "a-cards/skills/tidy/SKILL.md"]);
        expect(unzipped.ok ? unzipped.files.get("a-cards/assets/logo.png") : undefined).toBe("");
    });

    it("잘 줄어드는 ZIP 은 푸는 동안 바이트를 세어 한도를 넘는 순간 거절한다(압축한 크기만 보지 않는다)", () =>
    {
        const bomb = zipSync({ "plugin.json": strToU8("{}"), "big.txt": new Uint8Array(ENTRY_EXPANDED_LIMIT + 1) }, { level: 9 });
        const many = zipSync(Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`part-${index}.md`, new Uint8Array(TOTAL_EXPANDED_LIMIT / 4)])), { level: 9 });

        expect(bomb.byteLength).toBeLessThan(ZIP_LIMIT);
        expect(unzipBundle(bomb)).toEqual({ ok: false, reason: "ZIP 을 풀면 너무 커요." });
        expect(unzipBundle(many)).toEqual({ ok: false, reason: "ZIP 을 풀면 너무 커요." });
    });

    it("ZIP 이 아니거나 경로가 패키지 밖을 가리키면 거절한다", () =>
    {
        expect(unzipBundle(new Uint8Array([1, 2, 3]))).toEqual({ ok: false, reason: "ZIP 을 풀지 못했어요." });
        expect(unzipBundle(zipSync({ "../evil.md": strToU8("x") }))).toEqual({ ok: false, reason: "ZIP 의 경로가 패키지 밖을 가리켜요." });
    });
});

describe("묶음 올리기", () =>
{
    it("개발자 프로필이 없으면 올리지 못한다", async () =>
    {
        expect(await uploadBundle(zip(`n-${tag()}`), person("프로필 없음"))).toMatchObject({ ok: false, status: 403 });
    });

    it("버전의 내용에는 README · skills 아래의 글만 담고 commands · plugin.json · mcp.json 은 담지 않는다", async () =>
    {
        const withContent = await uploadBundle(zip(`c-${tag()}`, { "README.md": "# 안내", "commands/review.md": "리뷰" }), await developer());

        expect(withContent.ok && Object.keys(withContent.version.contentFiles ?? {})).toEqual(["README.md", "skills/tidy/SKILL.md"]);
    });

    it("검사에 걸리면 고칠 곳을 사람의 메시지로 모두 돌려준다", async () =>
    {
        expect(await uploadBundle(zip(`h-${tag()}`, { "hooks/hooks.json": "{}" }), await developer())).toEqual({ ok: false, status: 400, reason: "패키지에 고칠 곳이 있어요.", issues: ["훅은 업로드할 수 없어요. hooks 를 제거해 주세요."] });
    });

    it("plugin.json 이 가리키는 로고는 버전에 담고, 없거나 스크립트가 든 SVG 면 고칠 곳으로 돌려준다", async () =>
    {
        const config = await developer();
        const withLogo = (appId: string, svg?: string): Uint8Array => zipSync({
            [`${appId}/plugin.json`]: strToU8(JSON.stringify({ name: appId, version: "1.0.0", extensions: { "com.openai": { interface: { logo: "./assets/logo.svg" } }, "os-playground": { permissions: [], supportEmail: "help@example.com" } } })),
            [`${appId}/mcp.json`]: strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url: `https://${appId}.example.com/mcp` } } })),
            ...(svg === undefined ? {} : { [`${appId}/assets/logo.svg`]: strToU8(svg) }),
        });
        const good = await uploadBundle(withLogo(`l-${tag()}`, '<svg xmlns="http://www.w3.org/2000/svg"/>'), config);

        expect(good.ok ? good.version.logo : undefined).toEqual({ contentType: "image/svg+xml", base64: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64") });
        expect(await uploadBundle(withLogo(`m-${tag()}`), config)).toEqual({ ok: false, status: 400, reason: "패키지에 고칠 곳이 있어요.", issues: ["plugin.json 이 가리키는 로고(assets/logo.svg)를 찾지 못했어요."] });
        expect(await uploadBundle(withLogo(`s-${tag()}`, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), config)).toMatchObject({ ok: false, status: 400, issues: ["로고 SVG 에 스크립트나 바깥 주소가 있어요. 그림만 남겨 주세요."] });
    });

    it("올리면 패키지와 버전이 서고, 같은 ZIP 을 다시 올리면 같은 버전이며, 다른 개발자는 그 앱 번호로 올리지 못한다", async () =>
    {
        const config = await developer();
        const appId = `u-${tag()}`;
        const bytes = zip(appId);
        const first = await uploadBundle(bytes, config);
        const again = await uploadBundle(bytes, config);

        expect(first).toMatchObject({ ok: true, created: true, bundle: { appId }, version: { read: { appId, version: "1.0.0", displayName: "할 일 카드" }, skillFiles: { "skills/tidy/SKILL.md": expect.stringContaining("끝낸 카드") } } });
        expect(again).toMatchObject({ ok: true, created: false });
        expect(first.ok && again.ok ? again.version.id : "").toBe(first.ok ? first.version.id : "x");
        expect(await uploadBundle(bytes, await developer())).toMatchObject({ ok: false, status: 409 });
        expect((await myBundles(config)).map((row) => row.bundle.appId)).toEqual([appId]);
    });
});

describe("써 보는 버전과 스킬", () =>
{
    it("개발자가 제 버전을 제 조직에 설치하면 출처는 버전이고, 그 버전의 스킬이 플러그인 폴더로 실리며 SDK 는 <앱 번호>:<스킬 이름> 으로 호출한다", async () =>
    {
        const config = await developer();
        const appId = `s-${tag()}`;
        const uploaded = await uploadBundle(zip(appId), config);

        if (!uploaded.ok)
        {
            throw new Error("올라가야 한다");
        }

        expect(await installOwnVersion(uploaded.version.id, undefined, config)).toEqual({ ok: true, appId });
        expect((await myInstallation(appId, config))?.source).toEqual({ kind: "version", bundleId: uploaded.bundle.id, versionId: uploaded.version.id });

        const app = await getApp(appId, config);
        const { plugins, names } = app === undefined ? { plugins: [], names: [] } : await skillPlugins([app], config);
        const [plugin] = plugins;

        expect(plugins).toHaveLength(1);
        expect(names).toEqual([`${appId}:tidy`]);
        expect(plugin?.skipMcpDiscovery).toBe(true);
        expect(readFileSync(join(plugin?.path ?? "", "skills", "tidy", "SKILL.md"), "utf8")).toContain("끝낸 카드를 삭제해요.");
        expect(JSON.parse(readFileSync(join(plugin?.path ?? "", ".claude-plugin", "plugin.json"), "utf8"))).toMatchObject({ name: appId, version: "1.0.0" });
        expect(existsSync(join(plugin?.path ?? "", "mcp.json"))).toBe(false);
        await uninstallApp(appId, config);
    });

    it("남의 버전은 설치하지 못하고, 사설 앱이나 커넥터로 설치한 앱의 스킬은 싣지 않는다", async () =>
    {
        const config = await developer();
        const uploaded = await uploadBundle(zip(`o-${tag()}`), config);

        expect(await installOwnVersion(uploaded.ok ? uploaded.version.id : "", undefined, await developer())).toMatchObject({ ok: false, status: 404 });
        expect(await skillPlugins([{ id: "pasted", name: "x", server: { url: "https://x.example.com/mcp" }, permissions: [] }], config)).toEqual({ plugins: [], names: [] });
    });
});
