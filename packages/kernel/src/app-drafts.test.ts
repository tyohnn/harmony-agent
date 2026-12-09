import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deleteDraftVersion, draftAccount, reviewDraftView, saveReviewDraft } from "./app-drafts";
import { installOwnVersion, uploadBundle } from "./app-bundles";
import { submitVersion } from "./app-submissions";
import { kernelEnv, kernelFor, type KernelConfig } from "./config";
import { savePublisherProfile } from "./connectors";

/**
 * 제출 전 버전의 리뷰 초안과 최신 버전 삭제하기(7c-3). 서버를 두드리지 않는 주소로 올려, 제출은 리뷰 정보를 지나면 검사(커넥터 등록)에서 422 로 멈춘다.
 */
let root = "";
let tenant = "";
let other = "";

const person = (tenantId: string, userId: string = crypto.randomUUID()): KernelConfig =>
    kernelFor(tenantId, { kind: "person", userId, role: "owner", name: "개발자" }, kernelEnv({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root));

const userOf = (config: KernelConfig): string => (config.principal.kind === "person" ? config.principal.userId : "");

const positive = Array.from({ length: 5 }, (_, index) => ({ description: `장면 ${index}`, prompt: `말 ${index}`, tools_triggered: ["list_cards"], expected_behavior: `보임 ${index}` }));

const negative = Array.from({ length: 3 }, (_, index) => ({ description: `안 호출할 장면 ${index}`, prompt: `딴 말 ${index}` }));

const zip = (appId: string, version: string, openai: Readonly<Record<string, unknown>>): Uint8Array => zipSync({
    "plugin.json": strToU8(JSON.stringify({ name: appId, version, extensions: { "com.openai": openai, "os-playground": { displayName: "할 일 카드", permissions: [] } } })),
    "mcp.json": strToU8(JSON.stringify({ mcpServers: { todo: { type: "streamable-http", url: `https://${appId}.example.com/mcp` } } })),
});

/** 프로필을 만들고 버전을 올린다. 기본 묶음은 케이스만 있고 릴리스 노트 · 데모 영상이 없다 */
const developer = async (): Promise<{ readonly config: KernelConfig; readonly appId: string; readonly upload: (version: string, openai?: Readonly<Record<string, unknown>>, now?: Date) => Promise<string> }> =>
{
    const config = person(tenant);
    const appId = `d-${crypto.randomUUID().slice(0, 8)}`;

    await savePublisherProfile({ displayName: "임팩터스" }, config);

    const upload = async (version: string, openai: Readonly<Record<string, unknown>> = { review: { test_cases: { positive, negative } } }, now?: Date): Promise<string> =>
    {
        const uploaded = await uploadBundle(zip(appId, version, openai), config, now);

        if (!uploaded.ok)
        {
            throw new Error(uploaded.reason);
        }

        return uploaded.version.id;
    };

    return { config, appId, upload };
};

beforeAll(async () =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-app-drafts-"));
    writeFileSync(join(root, "turbo.json"), "{}");

    const env = kernelEnv({ PATH: process.env.PATH }, root);

    tenant = crypto.randomUUID();
    other = crypto.randomUUID();
    await env.store.ensureTenant({ id: tenant, name: "개발사" });
    await env.store.ensureTenant({ id: other, name: "다른 조직" });
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });
});

describe("리뷰 초안", () =>
{
    it("개발자는 제출 전 버전의 리뷰 초안(영상 · 릴리스 노트)을 저장하고 다시 읽는다. 남의 버전이면 404 다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0", { review: { test_cases: { positive, negative } }, publication: { countries: ["KR"] } });

        expect(await reviewDraftView(versionId, dev.config)).toEqual({ publication: { countries: ["KR"], translations: {} } });
        expect(await saveReviewDraft(versionId, { videoUrl: "https://v.example.com/demo", releaseNotes: "첫 버전이에요." }, dev.config, new Date("2026-11-08T00:00:00.000Z"))).toEqual({
            ok: true,
            draft: { versionId, videoUrl: "https://v.example.com/demo", releaseNotes: "첫 버전이에요.", updatedAt: "2026-11-08T00:00:00.000Z" },
        });
        expect((await reviewDraftView(versionId, dev.config))?.draft?.releaseNotes).toBe("첫 버전이에요.");

        const stranger = person(tenant);

        await savePublisherProfile({ displayName: "남" }, stranger);
        expect(await reviewDraftView(versionId, stranger)).toBeUndefined();
        expect(await saveReviewDraft(versionId, { releaseNotes: "남의 것" }, stranger)).toMatchObject({ ok: false, status: 404 });
        expect(await saveReviewDraft(versionId, { videoUrl: "http://v" }, dev.config)).toMatchObject({ ok: false, status: 400 });
    });

    it("데모 영상이 없으면 제출하지 못하고, 초안에 영상 · 릴리스 노트 · 리뷰 계정을 적으면 리뷰 정보를 지나 검사로 간다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");

        expect(await submitVersion(versionId, {}, dev.config)).toEqual({ ok: false, status: 400, reason: "릴리스 노트를 적어 주세요." });
        await saveReviewDraft(versionId, { releaseNotes: "첫 버전이에요." }, dev.config);
        expect(await submitVersion(versionId, {}, dev.config)).toEqual({ ok: false, status: 400, reason: "데모 영상 주소를 적어 주세요." });
        await saveReviewDraft(versionId, { releaseNotes: "첫 버전이에요.", videoUrl: "https://v.example.com/demo" }, dev.config);
        expect(await submitVersion(versionId, {}, dev.config)).toEqual({ ok: false, status: 400, reason: "리뷰 계정을 적어 주세요." });
        await saveReviewDraft(versionId, { releaseNotes: "첫 버전이에요.", videoUrl: "https://v.example.com/demo", account: { method: "password", loginUrl: "https://x.example.com/login", username: "r", password: "p" } }, dev.config);
        expect(await submitVersion(versionId, {}, dev.config)).toMatchObject({ ok: false, status: 422 });
    });

    it("제출한 버전의 초안은 고치지 못하고 409 다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const version = await dev.config.store.getVersion(versionId);
        const bundle = await dev.config.store.bundleByAppId(dev.appId);

        await dev.config.store.saveSubmission({
            id: crypto.randomUUID(),
            bundleId: bundle?.id ?? "",
            versionId,
            publisherId: bundle?.publisherId ?? "",
            status: "submitted",
            review: { positive: version?.read.review?.positive ?? [], negative: version?.read.review?.negative ?? [], releaseNotes: "n" },
            checks: [],
            needsReviewer: true,
            now: "2026-11-08T00:00:00.000Z",
        });
        expect(await saveReviewDraft(versionId, { releaseNotes: "고침" }, dev.config)).toMatchObject({ ok: false, status: 409 });
    });
});

describe("리뷰 계정", () =>
{
    const PASSWORD = { method: "password", loginUrl: "https://app.example.com/review-login", username: "reviewer@example.com", password: "비밀-1" };

    it("리뷰 계정을 저장하면 봉인해 초안에 두고, 다시 읽을 때는 비밀번호 없이 저장됐다는 것만 돌려준다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const saved = await saveReviewDraft(versionId, { releaseNotes: "첫 버전", account: PASSWORD }, dev.config);

        expect(saved).toMatchObject({ ok: true, draft: { account: { method: "password", username: "reviewer@example.com", hasPassword: true } } });
        expect(JSON.stringify(saved)).not.toContain("비밀-1");
        expect(JSON.stringify(await reviewDraftView(versionId, dev.config))).not.toContain("비밀-1");
        expect((await dev.config.store.getReviewDraft(versionId))?.sealedAccount).not.toContain("비밀-1");
    });

    it("비밀번호를 비워 저장하면 앞서 봉인한 비밀번호를 그대로 두고, 계정을 싣지 않은 저장은 계정을 그대로 둔다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");

        await saveReviewDraft(versionId, { account: PASSWORD }, dev.config);
        await saveReviewDraft(versionId, { account: { ...PASSWORD, username: "other@example.com", password: "" } }, dev.config);
        await saveReviewDraft(versionId, { releaseNotes: "노트만" }, dev.config);

        const draft = await dev.config.store.getReviewDraft(versionId);

        expect(draftAccount(versionId, draft, dev.config)).toEqual({ kind: "ok", account: { ...PASSWORD, username: "other@example.com" } });
    });

    it("봉인을 풀지 못한 계정은 없는 계정과 갈라 화면에 알리고, 제출은 다시 적을 때까지 막는다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0", { review: { test_cases: { positive, negative }, demo_recording_url: "https://v.example.com/demo" }, publication: { release_notes: "첫 버전" } });

        await dev.config.store.saveReviewDraft({ versionId, sealedAccount: "v1.풀리지.않는.글", now: "2026-11-09T00:00:00.000Z" });
        expect((await reviewDraftView(versionId, dev.config))?.draft).toMatchObject({ accountUnreadable: true });
        expect(await submitVersion(versionId, {}, dev.config)).toEqual({ ok: false, status: 400, reason: "저장한 리뷰 계정을 읽지 못했어요. 리뷰 계정을 다시 적어 주세요." });
    });

    it("메일 방식은 심사용 메일(OS_REVIEW_EMAIL)이 설정에 있을 때만 받는다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const withEmail: KernelConfig = { ...dev.config, reviewEmail: "review@os-playground.example" };

        expect(await saveReviewDraft(versionId, { account: { method: "email", invited: true } }, dev.config)).toMatchObject({ ok: false, status: 400 });
        expect(await saveReviewDraft(versionId, { account: { method: "email", invited: true } }, withEmail)).toMatchObject({ ok: true, draft: { account: { method: "email", invited: true } } });
        expect(await reviewDraftView(versionId, withEmail)).toMatchObject({ reviewEmail: "review@os-playground.example" });
        expect(kernelEnv({ OS_REVIEW_EMAIL: " review@os-playground.example " }, root).reviewEmail).toBe("review@os-playground.example");
    });
});

describe("초안 삭제하기", () =>
{
    it("최신 버전만 삭제할 수 있고, 삭제하면 버전과 초안이 사라져 버전 목록에서 빠진다", async () =>
    {
        const dev = await developer();
        // ⚠ 최신은 올린 때로 가린다. 같은 밀리초에 올리면 번호 차례로 갈려 시험이 흔들리니 때를 나눠 준다
        const first = await dev.upload("1.0.0", undefined, new Date("2026-11-08T00:00:00.000Z"));
        const latest = await dev.upload("1.1.0", undefined, new Date("2026-11-08T00:00:01.000Z"));
        const bundleId = (await dev.config.store.bundleByAppId(dev.appId))?.id ?? "";

        await saveReviewDraft(latest, { releaseNotes: "삭제할 초안" }, dev.config);
        expect(await deleteDraftVersion(first, dev.config)).toEqual({ ok: false, status: 409, reason: "최신 버전만 삭제할 수 있어요." });
        expect(await deleteDraftVersion(latest, dev.config)).toEqual({ ok: true, uninstalled: 0 });
        expect(await dev.config.store.getReviewDraft(latest)).toBeUndefined();
        expect((await dev.config.store.listVersions(bundleId)).map((row) => row.id)).toEqual([first]);
    });

    it("제출한 버전은 삭제하지 못하고 409 다 — 심사 기록이 그 버전을 가리킨다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const bundle = await dev.config.store.bundleByAppId(dev.appId);

        await dev.config.store.saveSubmission({ id: crypto.randomUUID(), bundleId: bundle?.id ?? "", versionId, publisherId: bundle?.publisherId ?? "", status: "submitted", review: { positive: [], negative: [], releaseNotes: "n" }, checks: [], needsReviewer: true, now: "2026-11-08T00:00:00.000Z" });
        expect(await deleteDraftVersion(versionId, dev.config)).toEqual({ ok: false, status: 409, reason: "이미 제출한 버전은 삭제할 수 없어요." });
    });

    it("최신 버전을 삭제하면 그 버전을 써 보기로 추가한 조직 · 사람들의 줄도 함께 걷는다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const elsewhere = person(other, userOf(dev.config));

        // ⚠ 앱은 그 조직의 사람만 추가한다(2026-11-18)
        for (const config of [dev.config, elsewhere])
        {
            await config.store.ensureMember(config.tenantId, { userId: userOf(config), role: "owner", name: "개발자" });
        }

        expect(await installOwnVersion(versionId, undefined, dev.config)).toMatchObject({ ok: true });
        expect(await installOwnVersion(versionId, undefined, elsewhere)).toMatchObject({ ok: true });
        expect(await deleteDraftVersion(versionId, dev.config)).toEqual({ ok: true, uninstalled: 2 });
        expect(await dev.config.store.getAppInstallation(tenant, userOf(dev.config), dev.appId)).toBeUndefined();
        expect(await dev.config.store.getAppInstallation(other, userOf(elsewhere), dev.appId)).toBeUndefined();
    });

    it("남의 버전은 삭제하지 못하고 404 다", async () =>
    {
        const dev = await developer();
        const versionId = await dev.upload("1.0.0");
        const stranger = person(tenant);

        await savePublisherProfile({ displayName: "남" }, stranger);
        expect(await deleteDraftVersion(versionId, stranger)).toMatchObject({ ok: false, status: 404 });
        expect(await dev.config.store.getVersion(versionId)).toBeDefined();
    });
});
