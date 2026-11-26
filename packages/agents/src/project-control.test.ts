import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { canControlProject, isProjectMaker } from "./project-control";

const person = (userId: string, role: "owner" | "member" = "member"): Principal => ({ kind: "person", userId, role, name: userId });

/**
 * 프로젝트를 다루는 사람(2026-11-18). 만든 사람 하나만 다루고 다른 조직원은 보기만 한다.
 */
describe("프로젝트를 다루는 사람", () =>
{
    const project = { createdBy: "u-maker" };

    it("만든 사람만 프로젝트를 다루고, 조직의 소유자와 다른 구성원은 보기만 한다", () =>
    {
        expect(canControlProject(project, person("u-maker"))).toBe(true);
        expect(canControlProject(project, person("u-owner", "owner"))).toBe(false);
        expect(canControlProject(project, person("u-member"))).toBe(false);
    });

    it("시스템의 길(일정 · 웹훅 · 앱 이벤트)은 그 프로젝트의 턴이라 막지 않는다", () =>
    {
        expect(canControlProject(project, { kind: "system", via: "schedule" })).toBe(true);
    });

    it("사람 번호만 알 때(턴을 시작한 사람)도 같은 판정이다: 만든 사람만 참이다", () =>
    {
        expect(isProjectMaker(project, "u-maker")).toBe(true);
        expect(isProjectMaker(project, "u-owner")).toBe(false);
    });
});
