import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { canControlProject, coordinatesOthersProject, runsOnOthersEnvironment } from "./project-control";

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
});

/**
 * 고용한 에이전트 하나는 한 사람이 만든 프로젝트들만 맡는다(보안 리뷰 2026-11-18). 고용한 에이전트가 맡은 프로젝트가 그 고용한 에이전트의 턴의 실행 주체를 정하므로(`runnerOf`), 남이 만든
 * 프로젝트를 맡은 고용한 에이전트를 제 프로젝트의 코디네이터로 고르면 그 고용한 에이전트의 일정 · 웹훅 · 앱 이벤트가 만든 사람의 연결로 돌지 않게 된다.
 */
describe("코디네이터로 고를 수 있는 고용한 에이전트", () =>
{
    const projects = [
        { id: "p-a", createdBy: "u-a", coordinator: { type: "instance", instanceId: "d-1" } },
        { id: "p-a2", createdBy: "u-a", coordinator: { type: "instance", instanceId: "d-2" } },
    ] as const;

    it("다른 사람이 만든 프로젝트를 맡은 고용한 에이전트는 고를 수 없다", () =>
    {
        expect(coordinatesOthersProject(projects, "d-1", "u-b")).toBe(true);
    });

    it("내가 만든 프로젝트만 맡은 고용한 에이전트와 아무 프로젝트도 맡지 않은 고용한 에이전트는 고를 수 있다", () =>
    {
        expect(coordinatesOthersProject(projects, "d-1", "u-a")).toBe(false);
        expect(coordinatesOthersProject(projects, "d-9", "u-b")).toBe(false);
    });

    it("코디네이터를 바꾸는 그 프로젝트는 세지 않는다", () =>
    {
        expect(coordinatesOthersProject(projects, "d-1", "u-b", "p-a")).toBe(false);
    });
});

/**
 * 코디네이터로 고르는 배포의 환경(보안 리뷰 2026-11-19). 프로젝트의 턴은 만든 사람의 연결로 도는데, 그 배포에 적힌 환경이 다른 사람의 것이면 그 사람이 환경을
 * 바꿔 남의 턴의 설정 · 컴퓨터를 움직이게 된다.
 */
describe("코디네이터의 환경", () =>
{
    it("배포에 적힌 환경의 주인이 프로젝트를 만든 사람이 아니면 코디네이터로 고르지 못한다", () =>
    {
        expect(runsOnOthersEnvironment({ createdBy: "u-a" }, "u-b")).toBe(true);
        expect(runsOnOthersEnvironment({ createdBy: "u-b" }, "u-b")).toBe(false);
    });

    it("환경이 적히지 않은 배포는 고를 수 있다", () =>
    {
        expect(runsOnOthersEnvironment(undefined, "u-b")).toBe(false);
    });
});
