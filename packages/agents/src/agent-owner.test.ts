import { describe, expect, it } from "vitest";

import { canJoinProject, canUseAgent, ownsInstance } from "./agent-owner";
import type { Principal } from "./identity";

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: userId });

/**
 * 에이전트 정의와 고용한 에이전트는 사람의 것이다(2026-11-20, 사람의 결정). 같은 조직의 소유자도 남의 것은 없는 것과 같다.
 */
describe("에이전트 정의와 고용한 에이전트의 주인", () =>
{
    it("에이전트 정의는 만든 사람만 읽고 고치고 보관하고 고용한다 — 같은 조직의 소유자에게도 남의 정의는 없는 것과 같다", () =>
    {
        const mine = { createdBy: "u-maker" };

        expect(canUseAgent(person("u-maker"), mine)).toBe(true);
        expect(canUseAgent(person("u-owner", "owner"), mine)).toBe(false);
        expect(canUseAgent(person("u-member"), mine)).toBe(false);
        // 하모니의 정의(주인 없음)는 어느 사람의 것도 아니고, 번호가 빈 사람은 빈 주인과도 맞지 않는다
        expect(canUseAgent(person("u-owner", "owner"), {})).toBe(false);
        expect(canUseAgent(person(""), { createdBy: "" })).toBe(false);
        // 시스템은 그 정의의 턴 자체라 막지 않는다
        expect(canUseAgent({ kind: "system", via: "schedule" }, mine)).toBe(true);
    });

    it("고용한 에이전트는 고용한 사람만 보고 움직인다", () =>
    {
        const hired = { hiredBy: "u-hirer" };

        expect(ownsInstance(person("u-hirer"), hired)).toBe(true);
        expect(ownsInstance(person("u-owner", "owner"), hired)).toBe(false);
        expect(ownsInstance(person("u-member"), hired)).toBe(false);
        expect(ownsInstance(person("u-owner", "owner"), {})).toBe(false);
        expect(ownsInstance({ kind: "system", via: "hook" }, hired)).toBe(true);
    });

    it("프로젝트에는 프로젝트를 만든 사람이 고용한 에이전트만 더한다", () =>
    {
        const project = { createdBy: "u-maker" };

        expect(canJoinProject(project, { hiredBy: "u-maker" })).toBe(true);
        expect(canJoinProject(project, { hiredBy: "u-other" })).toBe(false);
        expect(canJoinProject(project, {})).toBe(false);
        expect(canJoinProject({ createdBy: "" }, { hiredBy: "" })).toBe(false);
    });
});
