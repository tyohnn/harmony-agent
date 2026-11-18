import { describe, expect, it } from "vitest";

import { skillFilter } from "./skills";

/**
 * 에이전트 정의의 스킬을 SDK 의 스킬 필터(`Options.skills`)로 옮기는 규칙이다.
 * `loaded` 는 이 턴에 플러그인으로 실린 설치한 앱의 스킬 이름(`<앱 번호>:<스킬 이름>`)이다.
 */
describe("정의의 스킬을 SDK 의 스킬 필터로 옮기기", () =>
{
    const loaded = ["sample-todo:tidy", "sample-todo:triage", "notes:summarize"];

    it("정의에 스킬이 없으면 필터를 두지 않아 설치한 앱의 스킬이 모두 실린다", () =>
    {
        expect(skillFilter([], loaded)).toEqual({ dropped: [] });
    });

    it("custom 스킬은 설치한 앱의 스킬을 <앱 번호>:<스킬 이름> 으로 가리키고, 그 이름 그대로 필터에 싣는다", () =>
    {
        expect(skillFilter([{ type: "custom", skill_id: "sample-todo:tidy" }], loaded)).toEqual({ skills: ["sample-todo:tidy"], dropped: [] });
    });

    it("anthropic 스킬은 SDK 가 아는 이름이라 설치한 앱과 상관없이 그대로 넘긴다", () =>
    {
        expect(skillFilter([{ type: "anthropic", skill_id: "pdf" }, { type: "custom", skill_id: "notes:summarize" }], loaded)).toEqual({ skills: ["pdf", "notes:summarize"], dropped: [] });
    });

    it("이 조직에 설치한 앱의 버전에 없는 custom 스킬은 넘기지 않고 버린 것으로 돌려준다", () =>
    {
        const missing = { type: "custom" as const, skill_id: "linear:triage" };
        const absent = { type: "custom" as const, skill_id: "sample-todo:archive" };

        expect(skillFilter([{ type: "custom", skill_id: "sample-todo:tidy" }, missing, absent], loaded)).toEqual({
            skills: ["sample-todo:tidy"],
            dropped: [{ skill: missing, reason: "not-installed" }, { skill: absent, reason: "not-installed" }],
        });
    });

    it("<앱 번호>:<스킬 이름> 꼴이 아닌 custom 스킬은 가리키는 스킬을 알 수 없어 넘기지 않는다", () =>
    {
        const managed = { type: "custom" as const, skill_id: "skill_01AbCd" };
        const blank = { type: "anthropic" as const, skill_id: "  " };

        expect(skillFilter([managed, blank, { type: "custom", skill_id: "sample-todo:" }], loaded)).toEqual({
            skills: [],
            dropped: [{ skill: managed, reason: "malformed" }, { skill: blank, reason: "malformed" }, { skill: { type: "custom", skill_id: "sample-todo:" }, reason: "malformed" }],
        });
    });

    it("적은 스킬이 모두 버려지면 빈 필터를 넘겨 정의가 적지 않은 스킬도 보이지 않게 한다", () =>
    {
        expect(skillFilter([{ type: "custom", skill_id: "linear:triage" }], loaded).skills).toEqual([]);
    });

    it("같은 이름은 한 번만 싣고, 앞뒤 빈칸은 걷는다", () =>
    {
        expect(skillFilter([{ type: "anthropic", skill_id: " pdf " }, { type: "anthropic", skill_id: "pdf" }, { type: "custom", skill_id: "sample-todo:tidy", version: "1.0.0" }], loaded).skills).toEqual(["pdf", "sample-todo:tidy"]);
    });
});
