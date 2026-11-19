import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import { LOCAL_USER, type KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { archiveOrgSkill, createOrgSkill, decideOrgSkillVersion, listOrgSkills, PENDING_PROPOSAL_LIMIT } from "../org-skills";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { skillPropose } from "./skill";

/**
 * 독립 스킬의 새 버전 제안(`skill.propose`, 2026-11-06). 에이전트는 제안만 하고 사람이 승인해야 지금 버전이 된다.
 */
const body = (name: string, text = "본문"): string => `---\nname: ${name}\ndescription: 한국어 커밋 메시지를 쓴다\n---\n${text}`;
let temp: TempRoot;
let config: KernelConfig;
let deployment = "";
let caller: { readonly sessionId: string; readonly instanceId: string };

beforeAll(async () =>
{
    temp = tempRoot("kernel-skill-propose-");
    config = temp.config;
    deployment = (await hire((await createAgent(blankConfig("비서"), config)).id, { name: "비서" }, config))?.id ?? "";
    caller = { sessionId: await sessionInLedger(config, deployment), instanceId: deployment };
});

afterAll(() => temp.cleanup());

const created = async (name: string): Promise<string> =>
{
    const result = await createOrgSkill(name, body(name), config);

    return result.ok ? result.value.skill.id : "";
};

describe("skill.propose", () =>
{
    it("이미 있는 스킬의 새 버전을 제안으로 세우고, 승인 전에는 지금 버전이 바뀌지 않는다", async () =>
    {
        const id = await created("korean-commit");
        const outcome = await skillPropose.call({ name: "korean-commit", content: body("korean-commit", "에이전트가 고친 본문") }, caller, config);

        expect(outcome).toMatchObject({ ok: true, data: { skill: "korean-commit:korean-commit", version: 2, status: "proposed" } });
        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 1, pending: 1 });
    });

    it("사람이 승인하면 지금 버전이 된다. 에이전트가 승인하는 길은 없다", async () =>
    {
        const id = await created("review-notes");

        await skillPropose.call({ name: "review-notes", content: body("review-notes", "고친 본문") }, caller, config);
        await decideOrgSkillVersion(id, 2, "approved", config);

        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 2, pending: 0 });
    });

    it("세션이 보는 이름 <앱 번호>:<이름> 으로도 제안하고, 스토어 · 커넥터 앱의 스킬 이름이나 다른 조직 앱의 이름이면 없는 스킬로 답한다 — 고칠 수 있는 것은 조직 앱의 스킬뿐이다", async () =>
    {
        await created("daily-brief");
        await config.store.saveAppInstallation(config.tenantId, LOCAL_USER.id, { manifest: { id: "todo", name: "할 일", server: { url: "https://example.com/mcp" }, permissions: [] }, now: new Date().toISOString() });

        expect(await skillPropose.call({ name: "daily-brief:daily-brief", content: body("daily-brief", "고친 본문") }, caller, config)).toMatchObject({ ok: true, data: { skill: "daily-brief:daily-brief", status: "proposed" } });
        expect(await skillPropose.call({ name: "todo:daily-brief", content: body("daily-brief") }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "todo:weekly-review", content: body("weekly-review") }, caller, config)).toMatchObject({ ok: false });
    });

    it("없는 스킬은 새로 만들지 못한다. 스킬을 만드는 일은 사람만 한다", async () =>
    {
        expect(await skillPropose.call({ name: "no-such-skill", content: body("no-such-skill") }, caller, config)).toMatchObject({ ok: false });
    });

    it("보관한 스킬에는 제안하지 못하고 SKILL.md 모양이 아닌 글은 받지 않는다", async () =>
    {
        const archivedId = await created("old-skill");

        await created("shape-skill");
        await archiveOrgSkill(archivedId, config);

        expect(await skillPropose.call({ name: "old-skill", content: body("old-skill") }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "shape-skill", content: "그냥 글" }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "shape-skill", content: body("other-name") }, caller, config)).toMatchObject({ ok: false });
    });

    it("기다리는 제안이 한도에 닿으면 더 받지 않고, 사람이 정하면 다시 받는다", async () =>
    {
        const id = await created("flooded");

        for (let index = 0; index < PENDING_PROPOSAL_LIMIT; index += 1)
        {
            expect(await skillPropose.call({ name: "flooded", content: body("flooded", `제안 ${index}`) }, caller, config)).toMatchObject({ ok: true });
        }

        expect(await skillPropose.call({ name: "flooded", content: body("flooded", "넘치는 제안") }, caller, config)).toMatchObject({ ok: false });

        await decideOrgSkillVersion(id, 2, "rejected", config);

        expect(await skillPropose.call({ name: "flooded", content: body("flooded", "다시 낸 제안") }, caller, config)).toMatchObject({ ok: true });
    });

    it("올린 이는 호출한 고용한 에이전트이고, 다른 조직의 스킬은 찾지 못한다", async () =>
    {
        const id = await created("authored");

        await skillPropose.call({ name: "authored", content: body("authored", "제안") }, caller, config);

        expect((await config.store.listSkillVersions(config.tenantId, id)).find((each) => each.version === 2)?.authoredBy).toEqual({ type: "instance", instanceId: deployment });
        expect(await skillPropose.call({ name: "authored", content: body("authored") }, caller, { ...config, tenantId: "other-tenant" })).toMatchObject({ ok: false });
    });

    it("곁의 글 파일을 함께 내면 폴더로 서고, 경로가 서지 않거나 SKILL.md 를 files 에 넣으면 받지 않는다", async () =>
    {
        const id = await created("with-files");
        const outcome = await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "scripts/run.sh", content: "echo 안녕" }] }, caller, config);

        expect(outcome).toMatchObject({ ok: true, data: { version: 2 } });
        expect((await config.store.getSkillVersion(config.tenantId, id, 2))?.files.map((file) => file.path)).toEqual(["SKILL.md", "scripts/run.sh"]);
        expect(await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "../escape.sh", content: "x" }] }, caller, config)).toMatchObject({ ok: false });
        expect(await skillPropose.call({ name: "with-files", content: body("with-files"), files: [{ path: "SKILL.md", content: "x" }] }, caller, config)).toMatchObject({ ok: false });
    });
});
