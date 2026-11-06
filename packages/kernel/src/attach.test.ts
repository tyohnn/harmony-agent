import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, type AttachItem, type AttachTarget } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { attach, attachable, attachAllowed, detach, listAttached, loadedForSeat } from "./attach";
import { COLLEAGUE_USER } from "./auth/seed";
import { createTeam, addTeamMember } from "./teams";
import { ensureTenant, kernelFor, localConfig, type KernelConfig } from "./config";
import { createOrgSkill } from "./org-skills";
import { hireInLedger, projectInLedger } from "./testing/fixtures";

/**
 * 붙이기의 커널 쪽(2026-11-06). 판정은 도메인이 하고, 여기는 명부와 장부를 읽어 넘기는 길과 사람 없이 도는 길의 거절, 붙인 줄의 보이는 범위를 잰다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const SKILL = "---\nname: korean-commit\ndescription: 한국어 커밋 메시지를 쓴다\n---\n본문";
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let agentId = "";
let teamId = "";

const app = (appId: string): AttachItem => ({ kind: "app", appId });
const team = (): AttachTarget => ({ kind: "team", teamId });
const agent = (): AttachTarget => ({ kind: "agent", instanceId: agentId });

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-attach-"));
    writeFileSync(join(root, "turbo.json"), "{}");
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await ensureTenant(me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });
    agentId = await hireInLedger(me, "카피");
    teamId = (await createTeam("마케팅", me))?.id ?? "";
    await addTeamMember(teamId, { type: "user", userId: COLLEAGUE_USER.id }, me);
    await me.store.saveAppInstallation(me.tenantId, { manifest: { id: "notion", name: "노션", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, source: { kind: "connector", connectorId: "c1" }, now: "2026-11-06T00:00:00.000Z" });
});

describe("붙이기", () =>
{
    it("조직 소유자는 배포에 붙이고 팀원은 자기 팀에 붙인다", async () =>
    {
        expect((await attach(agent(), app("notion"), me)).ok).toBe(true);
        expect((await attach(team(), app("notion"), colleague)).ok).toBe(true);
        expect((await listAttached(me)).map((row) => row.target.kind)).toEqual(["agent", "team"]);
    });

    it("팀원은 배포에 붙이지 못한다. 거절은 403 과 해요체의 글이다", async () =>
    {
        const refused = await attach(agent(), app("notion"), colleague);

        expect(refused).toEqual({ ok: false, reason: expect.stringContaining("조직 소유자"), status: 403 });
        expect(await listAttached(me)).toEqual([]);
    });

    it("사람 없이 도는 길(시스템)은 붙이지도 떼지도 못한다", async () =>
    {
        const system = kernelFor(me.tenantId, { kind: "system", via: "schedule" }, me);

        expect(await attach(agent(), app("notion"), system)).toEqual({ ok: false, reason: "붙이기는 사람만 할 수 있어요.", status: 403 });
        expect(await detach(agent(), app("notion"), system)).toEqual({ ok: false, reason: "붙이기는 사람만 할 수 있어요.", status: 403 });
    });

    it("없는 자리는 404, 설치하지 않은 앱은 404 이고, 승인한 판이 없는 스킬은 409 다", async () =>
    {
        const created = await createOrgSkill("korean-commit", SKILL, me);
        const skillId = created.ok ? created.value.skill.id : "";

        expect(await attach({ kind: "team", teamId: crypto.randomUUID() }, app("notion"), me)).toMatchObject({ ok: false, status: 404 });
        expect(await attach(agent(), app("slack"), me)).toEqual({ ok: false, reason: "이 조직에 설치한 앱만 붙일 수 있어요.", status: 404 });
        expect(await attach(agent(), { kind: "skill", skillId: crypto.randomUUID() }, me)).toMatchObject({ ok: false, status: 404 });
        expect((await attach(agent(), { kind: "skill", skillId }, me)).ok).toBe(true);
    });

    it("떼면 사라지고 다시 떼면 removed 가 거짓이다. 자리를 맡지 않은 사람은 떼지 못한다", async () =>
    {
        await attach(team(), app("notion"), me);

        expect(await detach(team(), app("notion"), kernelFor(me.tenantId, { kind: "person", userId: crypto.randomUUID(), role: "member", name: "남" }, me))).toMatchObject({ ok: false, status: 403 });
        expect(await detach(team(), app("notion"), colleague)).toEqual({ ok: true, removed: true });
        expect(await detach(team(), app("notion"), colleague)).toEqual({ ok: true, removed: false });
    });
});

describe("붙인 줄이 보이는 범위", () =>
{
    it("비공개 팀에 붙인 줄은 그 팀의 사람과 소유자만 본다. 배포에 붙인 줄은 조직의 누구나 본다", async () =>
    {
        const secret = (await createTeam("비밀", me, new Date(), { visibility: "private" }))?.id ?? "";

        await attach({ kind: "team", teamId: secret }, app("notion"), me);
        await attach(agent(), app("notion"), me);

        expect((await listAttached(me)).map((row) => row.target.kind).sort()).toEqual(["agent", "team"]);
        expect((await listAttached(colleague)).map((row) => row.target.kind)).toEqual(["agent"]);
    });
});

describe("붙일 수 있는 것", () =>
{
    it("설치한 앱은 커넥터로 설치했는지와 함께, 스킬은 승인한 판이 있을 때만 싣는다", async () =>
    {
        await createOrgSkill("korean-commit", SKILL, me);

        const items = await attachable(me);

        expect(items.apps).toEqual([{ id: "notion", name: "노션", connector: true }]);
        expect(items.skills).toEqual([{ id: expect.any(String), name: "korean-commit", description: "한국어 커밋 메시지를 쓴다", version: 1 }]);
    });
});

describe("세션이 싣는 것", () =>
{
    it("어디에도 붙이지 않았으면 싣지 않고, 배포에 붙이면 그 배포의 세션만 싣는다", async () =>
    {
        const other = await hireInLedger(me, "그림");

        expect(await loadedForSeat({ instanceId: agentId }, me)).toEqual([]);

        await attach(agent(), app("notion"), me);

        expect((await loadedForSeat({ instanceId: agentId }, me)).map((row) => row.item)).toEqual([app("notion")]);
        expect(await loadedForSeat({ instanceId: other }, me)).toEqual([]);
    });

    it("프로젝트 채널의 세션은 프로젝트와 이 배포가 속한 참여 팀과 배포에 붙은 것을 싣는다", async () =>
    {
        const project = await projectInLedger("캠페인", me);
        const lead = project.coordinator.instanceId;

        await me.store.saveAppInstallation(me.tenantId, { manifest: { id: "figma", name: "피그마", server: { url: "http://127.0.0.1:1/mcp" }, permissions: [] }, now: "2026-11-06T00:00:00.000Z" });
        await attach({ kind: "project", projectId: project.id }, app("notion"), me);
        await attach({ kind: "agent", instanceId: lead }, app("figma"), me);
        // 이 배포가 속하지 않은 팀에 붙인 것은 따라오지 않는다
        await attach(team(), app("figma"), me);

        const loaded = await loadedForSeat({ instanceId: lead, channel: { kind: "project", projectId: project.id } }, me);

        expect(loaded.map((row) => row.item)).toEqual([app("notion"), app("figma")]);
    });
});

describe("붙이는 단추를 보일지", () =>
{
    it("붙일 수 있는 사람에게만 참이고, 사람 없이 도는 길에는 거짓이다", async () =>
    {
        expect(await attachAllowed(agent(), me)).toBe(true);
        expect(await attachAllowed(agent(), colleague)).toBe(false);
        expect(await attachAllowed(team(), colleague)).toBe(true);
        expect(await attachAllowed(team(), kernelFor(me.tenantId, { kind: "system", via: "schedule" }, me))).toBe(false);
    });
});
