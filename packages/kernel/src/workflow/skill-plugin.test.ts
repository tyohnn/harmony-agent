import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { WORKFLOW_SKILL_MD } from "./skill";
import { builtinSkillPlugin, withBuiltinSkills } from "./skill-plugin";

const roots: Array<string> = [];

const root = (): string =>
{
    const dir = mkdtempSync(join(tmpdir(), "harmony-skill-"));
    roots.push(dir);

    return dir;
};

afterEach(() =>
{
    for (const dir of roots.splice(0))
    {
        rmSync(dir, { recursive: true, force: true });
    }
});

describe("기본 스킬의 플러그인", () =>
{
    it("기본 스킬은 harmony 플러그인의 skills/workflow 로 서고, 디스크에서 바뀐 글은 다음에 실을 때 커널의 글로 되돌린다", () =>
    {
        const plugin = builtinSkillPlugin(root());
        const entry = join(plugin?.path ?? "", "skills/workflow/SKILL.md");

        expect(JSON.parse(readFileSync(join(plugin?.path ?? "", ".claude-plugin/plugin.json"), "utf8"))).toMatchObject({ name: "harmony" });
        expect(readFileSync(entry, "utf8")).toBe(WORKFLOW_SKILL_MD);

        writeFileSync(entry, "---\nname: workflow\ndescription: 바꿔 둔 지시\n---\n");
        builtinSkillPlugin(join(plugin?.path ?? "", "../../../.."));

        expect(readFileSync(entry, "utf8")).toBe(WORKFLOW_SKILL_MD);
    });

    it("에이전트 정의가 스킬을 골라 적었으면 기본 스킬을 그 목록에 더하고, 고르지 않았으면 필터를 세우지 않는다", () =>
    {
        expect(withBuiltinSkills({ skills: ["erp:close"] }).skills).toEqual(["erp:close", "harmony:workflow"]);
        expect(withBuiltinSkills({ skills: [] }).skills).toEqual(["harmony:workflow"]);
        expect(withBuiltinSkills<{ readonly skills?: ReadonlyArray<string> }>({}).skills).toBeUndefined();
    });
});
