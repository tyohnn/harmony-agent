import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { blankConfig } from "@os-playground/agents";

import type { KernelConfig } from "../config";
import { createAgent, hire } from "../instances";
import { archiveOrgSkill, createOrgSkill, decideOrgSkillVersion, listOrgSkills } from "../org-skills";
import { sessionInLedger } from "../testing/fixtures";
import { tempRoot, type TempRoot } from "../testing/root";
import { skillPropose } from "./skill";

/**
 * 독립 스킬의 새 판 제안(`skill.propose`, 2026-11-06). 에이전트는 제안만 하고 사람이 승인해야 지금 판이 된다.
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
    it("이미 있는 스킬의 새 판을 제안으로 세우고, 승인 전에는 지금 판이 바뀌지 않는다", async () =>
    {
        const id = await created("korean-commit");
        const outcome = await skillPropose.call({ name: "korean-commit", content: body("korean-commit", "에이전트가 고친 본문") }, caller, config);

        expect(outcome).toMatchObject({ ok: true, data: { skill: "korean-commit", version: 2, status: "proposed" } });
        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 1, pending: 1 });
    });

    it("사람이 승인하면 지금 판이 된다. 에이전트가 승인하는 길은 없다", async () =>
    {
        const id = await created("review-notes");

        await skillPropose.call({ name: "review-notes", content: body("review-notes", "고친 본문") }, caller, config);
        await decideOrgSkillVersion(id, 2, "approved", config);

        expect((await listOrgSkills(config)).find((row) => row.skill.id === id)).toMatchObject({ current: 2, pending: 0 });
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
});
