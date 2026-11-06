import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { attach } from "./attach";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, localConfig, type KernelConfig } from "./config";
import { addOrgSkillVersion, archiveOrgSkill, createOrgSkill, decideOrgSkillVersion, listOrgSkills, orgSkillDetail } from "./org-skills";
import { hireInLedger } from "./testing/fixtures";

/**
 * 독립 스킬의 커널 쪽(2026-11-06). 사람이 올린 판은 곧바로 서고 에이전트가 올린 판은 제안이며, 제안은 스킬을 만든 사람이나 소유자가 정한다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const body = (name: string, description = "한국어 커밋 메시지를 쓴다"): string => `---\nname: ${name}\ndescription: ${description}\n---\n본문`;
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let agentId = "";

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-org-skills-"));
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
});

const created = async (config: KernelConfig = me, name = "korean-commit"): Promise<string> =>
{
    const made = await createOrgSkill(name, body(name), config);

    if (!made.ok)
    {
        throw new Error(made.reason);
    }

    return made.value.skill.id;
};

describe("스킬 만들기", () =>
{
    it("첫 판이 곧바로 서고, 만든 사람이 기록된다", async () =>
    {
        const made = await createOrgSkill("korean-commit", body("korean-commit"), me);

        expect(made.ok && made.value.current).toBe(1);
        expect(made.ok && made.value.versions.map((row) => row.status)).toEqual(["approved"]);
        expect(made.ok && made.value.skill.createdBy).toBe(me.principal.kind === "person" ? me.principal.userId : "");
    });

    it("글이 서지 않으면 스킬도 세우지 않고 까닭을 해요체로 답한다", async () =>
    {
        expect(await createOrgSkill("korean-commit", "그냥 글", me)).toEqual({ ok: false, reason: "SKILL.md 맨 앞에 name 과 description 을 적어 주세요.", status: 400 });
        expect(await createOrgSkill("Bad", body("Bad"), me)).toMatchObject({ ok: false, status: 400 });
        expect(await listOrgSkills(me)).toEqual([]);
    });

    it("같은 이름은 보관한 뒤에도 다시 쓸 수 없다", async () =>
    {
        const id = await created();

        expect(await createOrgSkill("korean-commit", body("korean-commit"), me)).toMatchObject({ ok: false, status: 409 });

        await archiveOrgSkill(id, me);

        expect(await createOrgSkill("korean-commit", body("korean-commit"), me)).toMatchObject({ ok: false, status: 409 });
    });

    it("사람 없이 도는 길은 스킬을 만들지 못한다", async () =>
    {
        const system = kernelFor(me.tenantId, { kind: "system", via: "schedule" }, me);

        expect(await createOrgSkill("korean-commit", body("korean-commit"), system)).toEqual({ ok: false, reason: "스킬은 사람만 만들 수 있어요.", status: 403 });
    });
});

describe("판", () =>
{
    it("에이전트가 올린 판은 제안이라 지금 판이 되지 않고, 목록에 기다리는 제안의 수로 보인다", async () =>
    {
        const id = await created();
        const proposed = await addOrgSkillVersion(id, body("korean-commit", "고친 설명"), me, { type: "instance", instanceId: agentId });

        expect(proposed.ok && proposed.value.status).toBe("proposed");
        expect((await listOrgSkills(me))[0]).toMatchObject({ current: 1, description: "한국어 커밋 메시지를 쓴다", pending: 1 });
    });

    it("사람이 올린 판은 곧바로 지금 판이 된다", async () =>
    {
        const id = await created();

        await addOrgSkillVersion(id, body("korean-commit", "새 설명"), me);

        expect((await listOrgSkills(me))[0]).toMatchObject({ current: 2, description: "새 설명", pending: 0 });
    });

    it("스킬을 만든 사람도 조직 소유자도 아닌 사람은 판을 올리지 못한다. 승인을 건너뛰는 길을 두지 않는다", async () =>
    {
        const id = await created();

        expect(await addOrgSkillVersion(id, body("korean-commit", "몰래 바꾼 설명"), colleague)).toMatchObject({ ok: false, status: 403 });
        expect((await listOrgSkills(me))[0]).toMatchObject({ current: 1 });
    });

    it("스킬의 name 과 다른 글은 판으로 받지 않는다", async () =>
    {
        const id = await created();

        expect(await addOrgSkillVersion(id, body("other"), me)).toMatchObject({ ok: false, status: 400 });
    });

    it("보관한 스킬에는 판을 올리지 못한다", async () =>
    {
        const id = await created();

        await archiveOrgSkill(id, me);

        expect(await addOrgSkillVersion(id, body("korean-commit"), me)).toMatchObject({ ok: false, status: 409 });
    });
});

describe("제안 정하기", () =>
{
    it("스킬을 만든 사람이 승인하면 지금 판이 되고, 한 번 정한 제안은 다시 정하지 못한다", async () =>
    {
        const id = await created(colleague);

        await addOrgSkillVersion(id, body("korean-commit", "제안한 설명"), me, { type: "instance", instanceId: agentId });

        const approved = await decideOrgSkillVersion(id, 2, "approved", colleague);

        expect(approved.ok && approved.value).toMatchObject({ version: 2, status: "approved", decidedBy: COLLEAGUE_USER.id });
        expect((await listOrgSkills(me))[0]).toMatchObject({ current: 2, pending: 0 });
        expect(await decideOrgSkillVersion(id, 2, "rejected", colleague)).toMatchObject({ ok: false, status: 409 });
    });

    it("조직 소유자는 남이 만든 스킬의 제안도 거절한다. 거절한 제안은 지금 판이 되지 않는다", async () =>
    {
        const id = await created(colleague);

        await addOrgSkillVersion(id, body("korean-commit"), me, { type: "instance", instanceId: agentId });

        expect((await decideOrgSkillVersion(id, 2, "rejected", me)).ok).toBe(true);
        expect((await orgSkillDetail(id, me))?.current).toBe(1);
    });

    it("스킬을 만들지 않은 구성원은 정하지 못한다", async () =>
    {
        const id = await created(me);

        await addOrgSkillVersion(id, body("korean-commit"), me, { type: "instance", instanceId: agentId });

        expect(await decideOrgSkillVersion(id, 2, "approved", colleague)).toMatchObject({ ok: false, status: 403 });
    });

    it("없는 제안은 404 이다", async () =>
    {
        const id = await created();

        expect(await decideOrgSkillVersion(id, 9, "approved", me)).toMatchObject({ ok: false, status: 404 });
    });
});

describe("보관", () =>
{
    it("보관하면 그 스킬에 붙인 줄이 사라지고 목록에서 빠진다", async () =>
    {
        const id = await created();

        await attach({ kind: "agent", instanceId: agentId }, { kind: "skill", skillId: id }, me);
        await archiveOrgSkill(id, me);

        expect(await me.store.listAttachments(me.tenantId)).toEqual([]);
        expect(await listOrgSkills(me)).toEqual([]);
        expect((await listOrgSkills(me, { archived: true })).map((row) => row.skill.archived)).toEqual([true]);
    });

    it("스킬을 만들지 않은 구성원은 보관하지 못한다", async () =>
    {
        const id = await created(me);

        expect(await archiveOrgSkill(id, colleague)).toMatchObject({ ok: false, status: 403 });
    });
});
