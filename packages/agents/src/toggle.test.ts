import { describe, expect, it } from "vitest";

import { narrowSkills, toggleSeatKey, turnedOffOf } from "./toggle";

/**
 * 자리마다 끈 커넥터(앱)와 스킬(2026-11-11,
 * `docs/decisions/2026-11-11-앱과-스킬은-설치-연결-켜기의-세-층이고-자리마다-끈-것만-적는다.md`).
 */
describe("사람이 끈 앱과 스킬", () =>
{
    it("끈 줄을 종류마다 모은다. 적은 적 없는 것은 켜진 것이다", () =>
    {
        const off = turnedOffOf([{ kind: "app", id: "notion" }, { kind: "skill", id: "todo:triage" }, { kind: "app", id: "github" }]);

        expect([...off.apps].sort()).toEqual(["github", "notion"]);
        expect([...off.skills]).toEqual(["todo:triage"]);
        expect(off.apps.has("todo")).toBe(false);
    });

    it("끈 스킬은 그 턴의 스킬 필터에서 뺀다 — 정의에 스킬 필터가 없으면 실린 스킬에서 끈 것만 뺀 필터를 둔다", () =>
    {
        expect(narrowSkills(undefined, ["todo:triage", "todo:report", "org:회의록"], new Set(["todo:triage"]))).toEqual(["todo:report", "org:회의록"]);
    });

    it("정의가 적은 스킬 필터는 끈 목록과 상관없이 그대로다", () =>
    {
        expect(narrowSkills(["todo:triage", "org:회의록"], ["todo:triage", "org:회의록"], new Set(["todo:triage"]))).toEqual(["todo:triage", "org:회의록"]);
    });

    it("자리의 키는 DM 이면 고용한 에이전트와 사람, 채널이면 채널 하나다", () =>
    {
        expect(toggleSeatKey({ kind: "dm", instanceId: "i1", userId: "u1" })).toBe("dm:i1:u1");
        expect(toggleSeatKey({ kind: "team", teamId: "t1" })).toBe("team:t1");
        expect(toggleSeatKey({ kind: "project", projectId: "p1" })).toBe("project:p1");
    });

    it("실린 스킬 가운데 끈 것이 없으면 필터를 그대로 둔다 — 필터가 없던 턴에 필터를 새로 두지 않는다", () =>
    {
        expect(narrowSkills(undefined, ["todo:report"], new Set(["org:없는-스킬"]))).toBeUndefined();
        expect(narrowSkills(["todo:report"], ["todo:report"], new Set())).toEqual(["todo:report"]);
    });
});
