import { describe, expect, it } from "vitest";

import type { Principal } from "./identity";
import { canSeeChannel, canSeeSession } from "./visibility";

const person: Principal = { kind: "person", userId: "00000000-0000-4000-8000-000000000101", role: "member", name: "나" };
const system: Principal = { kind: "system", via: "schedule" };

describe("조직 안에서 보기(12단계)", () =>
{
    it("같은 조직의 사람은 그 조직의 팀 · 프로젝트 채널을 모두 본다", () =>
    {
        expect(canSeeChannel(person, { kind: "team", teamId: "t" })).toBe(true);
        expect(canSeeChannel(person, { kind: "project", projectId: "p" })).toBe(true);
    });

    it("같은 조직의 사람은 남이 연 세션 · 스레드의 세션 · 배포가 연 세션도 본다", () =>
    {
        expect(canSeeSession(person, { openedBy: "00000000-0000-4000-8000-000000000102" })).toBe(true);
        expect(canSeeSession(person, { threadId: "m", instanceId: "d" })).toBe(true);
        expect(canSeeSession(person, {})).toBe(true);
    });

    it("시스템은 그 조직의 채널과 세션을 모두 본다", () =>
    {
        expect(canSeeChannel(system, { kind: "team", teamId: "t" })).toBe(true);
        expect(canSeeSession(system, { openedBy: "00000000-0000-4000-8000-000000000102" })).toBe(true);
    });
});
