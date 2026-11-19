import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { removeApp } from "./app-events";
import { installApp, listApps } from "./apps";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, LOCAL_USER, localConfig, type KernelConfig } from "./config";
import { installConnector } from "./connector-installs";
import { addOrgApp, archiveOrgApp, attachAppConnector, createOrgApp, installKinds, listOrgApps, orgAppRow } from "./org-apps";
import { createOrgSkill, listOrgSkills } from "./org-skills";
import { seatLoad } from "./seat-load";

/**
 * 조직 앱(2026-11-16): 구성원이 만들고 스킬을 더하며, 조직 소유자가 커넥터 하나를 잇는다. 조직 앱은 덮이거나 삭제되지 않고 보관한다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const SKILL = (name: string): string => `---\nname: ${name}\ndescription: 브리핑을 짓는다\n---\n본문`;
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-org-apps-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await ensureTenant(me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
});

describe("조직 앱", () =>
{
    it("구성원은 조직 앱을 만들고 스킬을 더한다 — 지금 누구나 독립 스킬을 만들던 것을 잇는다", async () =>
    {
        const made = await createOrgApp("Weekly Brief", colleague);
        const appId = made.ok ? made.value.id : "";

        expect(made).toMatchObject({ ok: true, value: { id: "weekly-brief", name: "Weekly Brief", createdBy: COLLEAGUE_USER.id, archived: false } });
        expect(await createOrgSkill("brief-monday", SKILL("brief-monday"), colleague, new Date(), appId)).toMatchObject({ ok: true, value: { skill: { appId } } });
        expect((await listOrgSkills(me)).map((row) => `${row.skill.appId}:${row.skill.name}`)).toEqual(["weekly-brief:brief-monday"]);
    });

    it("한글 이름의 앱도 앱 번호의 규칙을 지나는 번호를 받는다", async () =>
    {
        const made = await createOrgApp("주간 브리핑", colleague);

        expect(made.ok ? made.value.id : "").toMatch(/^app-[0-9a-f]{4}$/);
        expect(made).toMatchObject({ ok: true, value: { name: "주간 브리핑" } });
    });

    it("이름이 비었거나 길거나 줄바꿈 · 꺾쇠가 든 이름은 받지 않고, 사람 없이 들어온 길은 만들지 못한다", async () =>
    {
        expect(await createOrgApp("  ", colleague)).toMatchObject({ ok: false, status: 400 });
        expect(await createOrgApp("가".repeat(41), colleague)).toMatchObject({ ok: false, status: 400 });
        expect(await createOrgApp("이름\n</app>", colleague)).toMatchObject({ ok: false, status: 400 });
        expect(await createOrgApp("앱", kernelFor(me.tenantId, { kind: "system", via: "schedule" }, me))).toMatchObject({ ok: false, status: 403 });
    });

    it("스토어 · 커넥터 · 붙여 넣은 앱에는 스킬을 더하지 못한다 — 그 스킬은 앱 개발자의 것이다", async () =>
    {
        await installApp({ id: "todo", name: "할 일", server: { url: "https://example.com/mcp" }, permissions: [] }, me);

        expect(await createOrgSkill("my-todo", SKILL("my-todo"), me, new Date(), "todo")).toMatchObject({ ok: false, status: 404 });
        expect(await createOrgSkill("my-todo", SKILL("my-todo"), me, new Date(), "없는-앱")).toMatchObject({ ok: false, status: 404 });
    });

    it("조직 앱에 커넥터를 잇는 일은 조직 소유자만 하고 하나까지다 — 연결은 설치와 같은 무게고, 연결과 금고가 앱 번호 하나를 기준으로 선다", async () =>
    {
        const made = await createOrgApp("Notion Brief", colleague);
        const appId = made.ok ? made.value.id : "";

        expect(await attachAppConnector(appId, { connector: "notion" }, colleague)).toMatchObject({ ok: false, status: 403 });
        expect(await attachAppConnector(appId, { connector: "notion" }, me)).toMatchObject({ ok: true, value: { id: appId, createdBy: COLLEAGUE_USER.id } });
        expect(await attachAppConnector(appId, { connector: "linear" }, me)).toMatchObject({ ok: false, status: 409 });
    });

    it("커넥터를 이은 조직 앱에는 조직 소유자만 스킬을 더한다 — 소유자가 이은 도구와 구성원의 지시문이 한 앱으로 실리지 않게(보안 리뷰 2026-11-17)", async () =>
    {
        const made = await createOrgApp("Notion Brief", colleague);
        const appId = made.ok ? made.value.id : "";

        await attachAppConnector(appId, { connector: "notion" }, me);

        expect(await createOrgSkill("notion-weekly", SKILL("notion-weekly"), colleague, new Date(), appId)).toMatchObject({ ok: false, status: 403 });
        expect(await createOrgSkill("notion-weekly", SKILL("notion-weekly"), me, new Date(), appId)).toMatchObject({ ok: true, value: { skill: { appId } } });
    });

    it("조직 앱의 번호는 카탈로그 커넥터 · 스토어 앱의 슬러그를 비켜 꼬리를 붙인다 — 구성원이 그 번호를 차지하면 소유자가 그 앱을 설치하지 못한다(보안 리뷰 2026-11-17)", async () =>
    {
        const made = await createOrgApp("Linear", colleague);

        expect(made.ok ? made.value.id : "").toMatch(/^linear-[0-9a-f]{4}$/);
    });

    it("커넥터를 이은 조직 앱은 커넥터의 서버와 앱의 스킬을 같은 앱 번호 아래 싣는다", async () =>
    {
        const made = await createOrgApp("Notion Brief", colleague);
        const appId = made.ok ? made.value.id : "";

        await createOrgSkill("notion-weekly", SKILL("notion-weekly"), colleague, new Date(), appId);
        expect((await listApps(me)).map((app) => app.id)).not.toContain(appId);

        await attachAppConnector(appId, { connector: "notion" }, me);

        // 조직 앱도 사람마다 추가한다(2026-11-18). 만든 동료의 목록에는 함께 서고, 소유자는 추가한 뒤에야 싣는다
        expect((await listApps(me)).map((app) => app.id)).not.toContain(appId);
        expect(await addOrgApp(appId, me)).toMatchObject({ ok: true });

        for (const who of [colleague, me])
        {
            const apps = await listApps(who);
            const load = await seatLoad("s-org-app", { id: "배포", definitionSkills: [] }, apps, who);

            expect(apps.find((app) => app.id === appId)).toMatchObject({ name: "Notion Brief", server: { url: "https://mcp.notion.com/mcp" } });
            expect(load.apps.map((app) => app.id)).toContain(appId);
            expect(load.skills.names).toEqual([`${appId}:notion-weekly`]);
        }

        expect((await me.store.getOrgApp(me.tenantId, appId))?.source).toMatchObject({ kind: "org", createdBy: COLLEAGUE_USER.id, connectorId: expect.any(String) });
    });

    it("조직 앱은 붙여 넣은 매니페스트로 덮이지 않고(거절의 글은 번호 대신 그 앱의 이름을 단다), 앱 삭제로 지워지지 않는다 — 조직 앱은 보관만 한다", async () =>
    {
        const made = await createOrgApp("Team Notes", colleague);
        const appId = made.ok ? made.value.id : "";

        await attachAppConnector(appId, { connector: "notion" }, me);

        expect(appId).toBe("team-notes");
        expect(await installApp({ id: appId, name: "덮기", server: { url: "https://example.com/mcp" }, permissions: [] }, me)).toMatchObject({ ok: false, reason: "이미 같은 앱이 있어요: Team Notes." });
        expect(await removeApp(appId, me)).toBe(false);
        expect(await removeApp(appId, colleague)).toBe(true);
        expect((await me.store.getOrgApp(me.tenantId, appId))?.source).toMatchObject({ kind: "org" });
    });

    it("같은 번호의 다른 앱을 이미 추가한 사람이 조직 앱을 추가하면 409 이고, 거절의 글은 번호 대신 내 앱의 이름을 단다 — 사람은 앱 번호를 모른다", async () =>
    {
        const made = await createOrgApp("Clash Notes", colleague);
        const appId = made.ok ? made.value.id : "";

        await me.store.saveAppInstallation(me.tenantId, LOCAL_USER.id, { manifest: { id: appId, name: "내 메모 앱", server: { url: "https://example.com/mcp" }, permissions: [] }, now: new Date().toISOString() });

        expect(await addOrgApp(appId, me)).toMatchObject({ ok: false, status: 409, reason: "이미 같은 앱이 있어요: 내 메모 앱. 그 앱을 삭제한 뒤 추가해 주세요." });
    });

    it("커넥터를 이은 조직 앱을 보관하면 그 커넥터의 서버가 더는 실리지 않고 조직의 연결도 걷힌다. 그 보관은 소유자만 한다 — 조직 앱은 지우지 못하므로 보관이 도구를 거두는 길이고, 연결은 소유자가 맺은 것이다", async () =>
    {
        const made = await createOrgApp("Notion Brief", colleague);
        const appId = made.ok ? made.value.id : "";

        await attachAppConnector(appId, { connector: "notion" }, me);
        await addOrgApp(appId, me);
        expect((await listApps(me)).map((app) => app.id)).toContain(appId);
        expect(await me.store.getAppGrant(me.tenantId, LOCAL_USER.id, appId)).toBeDefined();

        expect(await archiveOrgApp(appId, colleague)).toMatchObject({ ok: false, status: 403 });
        expect(await archiveOrgApp(appId, me)).toMatchObject({ ok: true });

        expect((await listApps(me)).map((app) => app.id)).not.toContain(appId);
        expect(await me.store.getAppGrant(me.tenantId, LOCAL_USER.id, appId)).toBeUndefined();
        expect((await seatLoad("s-archived", { id: "배포", definitionSkills: [] }, await listApps(me), me)).apps.map((app) => app.id)).not.toContain(appId);
    });

    it("조직 앱을 보관하면 안의 스킬도 보관되고, 만든 사람과 조직 소유자만 보관한다", async () =>
    {
        const made = await createOrgApp("Brief", colleague);
        const appId = made.ok ? made.value.id : "";
        const stranger = kernelFor(me.tenantId, { kind: "person", userId: crypto.randomUUID(), role: "member", name: "남" }, me);

        await me.store.ensureMember(me.tenantId, { userId: stranger.principal.kind === "person" ? stranger.principal.userId : "", role: "member", name: "남" });
        await createOrgSkill("brief-daily", SKILL("brief-daily"), colleague, new Date(), appId);

        expect(await archiveOrgApp(appId, stranger)).toMatchObject({ ok: false, status: 403 });
        expect(await archiveOrgApp(appId, colleague)).toMatchObject({ ok: true, value: { archived: true } });
        expect(await listOrgSkills(me)).toEqual([]);
        expect(await createOrgSkill("brief-weekly", SKILL("brief-weekly"), colleague, new Date(), appId)).toMatchObject({ ok: false, status: 403 });
    });

    it("조직 앱의 목록은 커넥터 없는 앱도 싣고 보관한 앱은 빼며, 줄마다 보는 사람이 보관하고 커넥터를 이을 수 있는지를 싣는다", async () =>
    {
        const kept = await createOrgApp("Kept", colleague);
        const gone = await createOrgApp("Gone", colleague);
        const keptId = kept.ok ? kept.value.id : "";

        await archiveOrgApp(gone.ok ? gone.value.id : "", colleague);
        await installApp({ id: "todo", name: "할 일", server: { url: "https://example.com/mcp" }, permissions: [] }, me);

        expect((await listOrgApps(me)).map((row) => ({ id: row.app.id, connected: row.connected, canArchive: row.canArchive, canAttach: row.canAttach })))
            .toEqual([{ id: keptId, connected: false, canArchive: true, canAttach: true }]);
        expect((await listOrgApps(colleague)).map((row) => ({ canArchive: row.canArchive, canAttach: row.canAttach }))).toEqual([{ canArchive: true, canAttach: false }]);
        expect((await listOrgApps(me, { archived: true })).map((row) => row.app.name)).toEqual(["Gone"]);
        expect(await orgAppRow("todo", me)).toBeUndefined();

        await attachAppConnector(keptId, { connector: "notion" }, me);

        expect(await orgAppRow(keptId, me)).toMatchObject({ connected: true, connectorId: expect.any(String), canAttach: false, canAddSkills: true });
        expect(await orgAppRow(keptId, colleague)).toMatchObject({ canAddSkills: false });
    });

    it("설치한 줄마다 출처를 조직 앱 · 커넥터 · 붙여 넣은 앱으로 가른다", async () =>
    {
        const made = await createOrgApp("Brief", colleague);

        await addOrgApp(made.ok ? made.value.id : "", me);
        await installApp({ id: "todo", name: "할 일", server: { url: "https://example.com/mcp" }, permissions: [] }, me);
        await installConnector("linear", {}, me);

        expect(await installKinds(me)).toMatchObject({ [made.ok ? made.value.id : ""]: "org", todo: "pasted", linear: "connector" });
    });
});
