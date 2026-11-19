import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, localConfig, type KernelConfig } from "./config";
import { createOrgSkill, listOrgSkills } from "./org-skills";
import { addStandaloneSkill, decideListing, myListings, reviewQueue, standaloneFiles, standaloneSkills, submitSkillToStore, withdrawListing } from "./skill-store";
import { myInstallation } from "./installations";

/**
 * 독립 스킬의 스토어 게시(2026-11-10): 올리기 → 심사 → 탐색 → 다른 조직의 추가. 심사자는 `OS_REVIEWERS` 가 비어 있으면 개발에서 소유자다.
 */
const COLLEAGUE = { kind: "person", userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name } as const;
const body = (name: string, description = "주간 보고를 쓴다"): string => `---\nname: ${name}\ndescription: ${description}\n---\n본문`;
const saved = process.env.OS_REVIEWERS;
let root = "";
let me: KernelConfig;
let colleague: KernelConfig;
let neighbor: KernelConfig;

beforeAll(() =>
{
    root = mkdtempSync(join(tmpdir(), "kernel-skill-store-"));
    writeFileSync(join(root, "turbo.json"), "{}");
    process.env.OS_REVIEWERS = "";
});

afterAll(() =>
{
    rmSync(root, { recursive: true, force: true });

    if (saved === undefined)
    {
        delete process.env.OS_REVIEWERS;
    }
    else
    {
        process.env.OS_REVIEWERS = saved;
    }
});

beforeEach(async () =>
{
    me = { ...localConfig({ PATH: process.env.PATH, KERNEL_MODE: "replay" }, root), store: memoryStore() };
    colleague = kernelFor(me.tenantId, COLLEAGUE, me);
    await ensureTenant(me);
    await me.store.ensureMember(me.tenantId, { userId: COLLEAGUE_USER.id, role: "member", name: COLLEAGUE_USER.name });

    const otherTenant = crypto.randomUUID();

    const neighborId = crypto.randomUUID();

    neighbor = kernelFor(otherTenant, { kind: "person", userId: neighborId, role: "owner", name: "이웃" }, me);
    await ensureTenant(neighbor);
    await me.store.ensureMember(otherTenant, { userId: neighborId, role: "owner", name: "이웃" });
});

const skillOf = async (config: KernelConfig, name = "weekly-report"): Promise<string> =>
{
    const made = await createOrgSkill(name, body(name), config);

    if (!made.ok)
    {
        throw new Error(made.reason);
    }

    return made.value.skill.id;
};

describe("독립 스킬의 스토어 게시", () =>
{
    it("조직 소유자만 올리고, 지금 버전의 글 파일을 그대로 담으며 표 밖의 카테고리는 버린다", async () =>
    {
        const id = await skillOf(me);

        expect(await submitSkillToStore(id, ["글쓰기"], colleague)).toMatchObject({ ok: false, status: 403 });

        const made = await submitSkillToStore(id, ["글쓰기", "없는 것"], me);

        expect(made).toMatchObject({ ok: true, value: { name: "weekly-report", status: "submitted", categories: ["글쓰기"], version: 1 } });
        expect(made.ok && made.value.files.map((file) => file.path)).toEqual(["SKILL.md"]);
        expect(await submitSkillToStore(id, [], me)).toMatchObject({ ok: false, status: 409 });
        expect((await myListings(me)).length).toBe(1);
        expect((await myListings(neighbor)).length).toBe(0);
    });

    it("심사자만 정하고, 게시하기 전에는 탐색에 서지 않으며, 거절에는 이유가 있어야 하고, 정한 줄은 다시 정하지 못한다", async () =>
    {
        const made = await submitSkillToStore(await skillOf(me), [], me);
        const listing = made.ok ? made.value.id : "";

        expect(await reviewQueue(colleague)).toMatchObject({ ok: false, status: 403 });
        expect(await reviewQueue(me)).toMatchObject({ ok: true });
        expect(await decideListing(listing, { status: "published" }, colleague)).toMatchObject({ ok: false, status: 403 });
        expect((await standaloneSkills(neighbor)).length).toBe(0);
        expect(await decideListing(listing, { status: "rejected" }, me)).toMatchObject({ ok: false, status: 400 });
        expect(await decideListing(listing, { status: "published" }, me)).toMatchObject({ ok: true, value: { status: "published" } });
        expect(await decideListing(listing, { status: "rejected", reason: "다시" }, me)).toMatchObject({ ok: false, status: 409 });
        expect((await standaloneSkills(neighbor)).map((row) => row.name)).toEqual(["weekly-report"]);
        expect(typeof (await standaloneSkills(neighbor))[0]?.publisherName).toBe("string");
    });

    it("다른 조직의 소유자가 추가하면 그 버전이 그 조직의 독립 스킬로 복사되고, 이름이 겹치면 거절하며, 추가한 조직의 수가 선다", async () =>
    {
        const made = await submitSkillToStore(await skillOf(me), ["글쓰기"], me);
        const listing = made.ok ? made.value.id : "";

        await decideListing(listing, { status: "published" }, me);

        expect((await standaloneFiles(listing, neighbor))?.files.map((file) => file.path)).toEqual(["SKILL.md"]);

        const added = await addStandaloneSkill(listing, neighbor);

        expect(added).toMatchObject({ ok: true });
        // 화면이 추가한 스킬을 그 스킬이 든 조직 앱의 파일 탭에서 열도록 앱 번호도 돌려준다
        expect((await listOrgSkills(neighbor)).map((row) => [row.skill.name, row.skill.appId])).toEqual([["weekly-report", added.ok ? added.value.appId : undefined]]);
        expect((await standaloneSkills(neighbor))[0]).toMatchObject({ adds: 1, added: true });
        expect((await standaloneSkills(me))[0]).toMatchObject({ adds: 1, added: false });
        expect(await addStandaloneSkill(listing, neighbor)).toMatchObject({ ok: false, status: 409 });
        // 이름이 겹쳐 만들지 못한 시도는 추가 기록을 남기지 않는다(처음 추가한 한 곳만 센다)
        expect((await standaloneSkills(neighbor))[0]).toMatchObject({ adds: 1, added: true });
        expect(await addStandaloneSkill(listing, colleague)).toMatchObject({ ok: false, status: 403 });
    });

    it("스킬 스토어에서 추가한 스킬은 그 조직의 새 조직 앱 하나로 들어온다 — 설치하는 단위는 앱 하나다", async () =>
    {
        const made = await submitSkillToStore(await skillOf(me), [], me);
        const listing = made.ok ? made.value.id : "";

        await decideListing(listing, { status: "published" }, me);
        await addStandaloneSkill(listing, neighbor);

        const skill = (await listOrgSkills(neighbor))[0]?.skill;

        expect(skill?.appId).toBe("weekly-report");
        expect((await myInstallation(skill?.appId ?? "", neighbor))?.source).toMatchObject({ kind: "org" });
    });

    it("올린 조직의 소유자가 거두면 탐색에서 빠지고 파일도 내지 않는다", async () =>
    {
        const made = await submitSkillToStore(await skillOf(me), [], me);
        const listing = made.ok ? made.value.id : "";

        await decideListing(listing, { status: "published" }, me);
        expect(await withdrawListing(listing, neighbor)).toMatchObject({ ok: false, status: 404 });
        expect(await withdrawListing(listing, me)).toMatchObject({ ok: true, value: { status: "withdrawn" } });
        expect((await standaloneSkills(neighbor)).length).toBe(0);
        expect(await standaloneFiles(listing, neighbor)).toBeUndefined();
    });
});
