import { describe, expect, it } from "vitest";

import { AGENT_TOOLSET, blankConfig } from "./definition";
import { definitionChange, harmonyConfig, HARMONY_NAME, isHarmony, isManaged, MANAGED_KEY } from "./harmony";

/**
 * 하모니(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 * 운영이 정의한 기본 에이전트이고 조직은 고치지 못한다.
 */
describe("운영이 관리하는 정의", () =>
{
    it("하모니의 정의는 기본 제공 도구를 켜고 관리 표시를 단다", () =>
    {
        const config = harmonyConfig();

        expect(config.name).toBe(HARMONY_NAME);
        expect(config.tools.some((tool) => tool.type === AGENT_TOOLSET)).toBe(true);
        expect(isManaged(config)).toBe(true);
        expect(isHarmony(config)).toBe(true);
    });

    it("운영이 관리하는 정의는 조직이 고치지 못한다. 하모니는 조직이 고치지 못한다(사람의 결정)", () =>
    {
        const current = harmonyConfig();

        expect(definitionChange(current, { ...current, system: "다른 지침" })).toBe("managed");
        expect(definitionChange(current, current)).toBe("managed");
    });

    it("하모니의 정의는 운영이 관리해서 조직이 앱 · 규칙 · 트리거를 고치지 못한다", () =>
    {
        const current = harmonyConfig();

        expect(definitionChange(current, { ...current, apps: ["linear"] })).toBe("managed");
        expect(definitionChange(current, { ...current, rules: ["보고는 결론부터 쓴다"] })).toBe("managed");
        expect(definitionChange(current, { ...current, triggers: [{ kind: "webhook", message: "새 이슈를 살펴 줘" }] })).toBe("managed");
    });

    it("관리 표시가 없는 정의는 지금처럼 고친다", () =>
    {
        const current = blankConfig("리서처");

        expect(isManaged(current)).toBe(false);
        expect(definitionChange(current, { ...current, system: "자료를 찾는다" })).toBe("allowed");
        expect(definitionChange(undefined, current)).toBe("allowed");
    });

    it("조직이 만들거나 고치는 정의에는 관리 표시를 붙이지 못한다. 붙이면 잠긴 정의를 흉내 낸다", () =>
    {
        const forged = { ...blankConfig("가짜"), metadata: { [MANAGED_KEY]: "harmony" } };

        expect(definitionChange(undefined, forged)).toBe("forged");
        expect(definitionChange(blankConfig("가짜"), forged)).toBe("forged");
        expect(definitionChange(undefined, { ...blankConfig("메모"), metadata: { team: "마케팅" } })).toBe("allowed");
    });
});
