import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { memoryStore, skillObjectKey } from "@os-playground/agents";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { attach } from "./attach";
import { sha256Hex } from "./drive-bytes";
import { COLLEAGUE_USER } from "./auth/seed";
import { ensureTenant, kernelFor, localConfig, personOf, type KernelConfig } from "./config";
import { addOrgSkillVersion, archiveOrgSkill, createOrgSkill, decideOrgSkillVersion, listOrgSkills, orgSkillDetail, orgSkillFile } from "./org-skills";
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

describe("폴더", () =>
{
    const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
    const folder = (name: string, script = "echo 안녕"): ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }> => [
        { path: "SKILL.md", bytes: encode(body(name)) },
        { path: "scripts/run.sh", bytes: encode(script) },
        { path: "assets/logo.png", bytes: new Uint8Array([137, 80, 78, 71]) },
    ];

    it("폴더를 올리면 판이 파일 목록을 들고, 파일마다 바이트를 다시 읽는다", async () =>
    {
        const made = await createOrgSkill("folder-skill", folder("folder-skill"), me);

        expect(made.ok).toBe(true);

        const id = made.ok ? made.value.skill.id : "";
        const files = made.ok ? made.value.versions[0]?.files ?? [] : [];

        expect(files.map((file) => [file.path, file.mediaType])).toEqual([["SKILL.md", "text/markdown"], ["assets/logo.png", "image/png"], ["scripts/run.sh", "text/plain"]]);
        expect(new TextDecoder().decode((await orgSkillFile(id, 1, "scripts/run.sh", me))?.bytes)).toBe("echo 안녕");
        expect(new TextDecoder().decode((await orgSkillFile(id, 1, "SKILL.md", me))?.bytes)).toBe(body("folder-skill"));
        expect(await orgSkillFile(id, 1, "missing.txt", me)).toBeUndefined();
    });

    it("판이 바뀌어도 같은 바이트는 한 번만 두고, 바뀐 파일만 새 열쇠로 둔다", async () =>
    {
        const made = await createOrgSkill("dedupe-skill", folder("dedupe-skill"), me);
        const id = made.ok ? made.value.skill.id : "";

        expect(await addOrgSkillVersion(id, folder("dedupe-skill", "echo 바뀜"), me)).toMatchObject({ ok: true });

        const [first, second] = await Promise.all([me.store.getSkillVersion(me.tenantId, id, 1), me.store.getSkillVersion(me.tenantId, id, 2)]);
        const sha = (files: ReadonlyArray<{ readonly path: string; readonly sha256: string }> | undefined, path: string): string => files?.find((file) => file.path === path)?.sha256 ?? "";

        expect(sha(first?.files, "assets/logo.png")).toBe(sha(second?.files, "assets/logo.png"));
        expect(sha(first?.files, "scripts/run.sh")).not.toBe(sha(second?.files, "scripts/run.sh"));
        expect(await me.bytes.get(skillObjectKey(me.tenantId, sha(second?.files, "scripts/run.sh")))).toBeDefined();
    });

    it("같은 열쇠에 해시가 맞지 않는 바이트(쓰다 만 바이트)가 있으면 받아 두지 않는다", async () =>
    {
        const script = encode("echo 온전한 바이트");
        const made = await createOrgSkill("first-skill", [{ path: "SKILL.md", bytes: encode(body("first-skill")) }], me);
        const sha = sha256Hex(script);

        expect(made.ok).toBe(true);
        await me.bytes.put(skillObjectKey(me.tenantId, sha), encode("echo 온전"), "text/plain");

        expect(await createOrgSkill("broken-skill", [{ path: "SKILL.md", bytes: encode(body("broken-skill")) }, { path: "run.sh", bytes: script }], me)).toMatchObject({ ok: false, status: 409 });
        expect((await listOrgSkills(me)).map((row) => row.skill.name)).not.toContain("broken-skill");
    });

    it("루트에 SKILL.md 가 없거나 경로가 폴더 밖을 가리키면 받지 않는다", async () =>
    {
        expect(await createOrgSkill("no-entry", [{ path: "docs/SKILL.md", bytes: encode(body("no-entry")) }], me)).toMatchObject({ ok: false, status: 400, reason: "폴더 맨 위에 SKILL.md를 넣어 주세요." });
        expect(await createOrgSkill("escape", [...folder("escape"), { path: "../x", bytes: encode("x") }], me)).toMatchObject({ ok: false, status: 400 });
        expect(await createOrgSkill("bad-utf8", [{ path: "SKILL.md", bytes: new Uint8Array([0xff, 0xfe]) }], me)).toMatchObject({ ok: false, status: 400 });
    });

    it("폴더를 받기 전의 판(파일 목록이 빈 판)은 SKILL.md 하나뿐인 폴더로 보인다", async () =>
    {
        const id = await created(me, "legacy-skill");

        await me.store.addSkillVersion(me.tenantId, id, { files: [], content: body("legacy-skill"), description: "옛 판", authoredBy: { type: "user", userId: personOf(me)?.userId ?? "" }, now: "2026-11-06T00:00:00.000Z" });

        const detail = await orgSkillDetail(id, me);

        expect(detail?.versions.find((each) => each.version === 2)?.files.map((file) => file.path)).toEqual(["SKILL.md"]);
        expect(new TextDecoder().decode((await orgSkillFile(id, 2, "SKILL.md", me))?.bytes)).toBe(body("legacy-skill"));
    });
});
