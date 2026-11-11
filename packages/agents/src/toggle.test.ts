import { describe, expect, it } from "vitest";

import { narrowSkills, turnedOffOf } from "./toggle";

/**
 * 사람이 DM 의 「+」 메뉴에서 끈 커넥터(앱)와 스킬(2026-11-11,
 * `docs/decisions/2026-11-11-DM-의-커넥터와-스킬은-사람이-끈-것만-장부에-적고-그-사람의-DM-차례에서-뺀다.md`).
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

    it("끈 스킬은 그 차례의 스킬 필터에서 뺀다 — 정의에 스킬 필터가 없으면 실린 스킬에서 끈 것만 뺀 필터를 둔다", () =>
    {
        const loaded = ["todo:triage", "todo:report", "org:회의록"];

        expect(narrowSkills(undefined, loaded, new Set(["todo:triage"]))).toEqual(["todo:report", "org:회의록"]);
        expect(narrowSkills(["todo:triage", "org:회의록"], loaded, new Set(["todo:triage"]))).toEqual(["org:회의록"]);
    });

    it("실린 스킬 가운데 끈 것이 없으면 필터를 그대로 둔다 — 필터가 없던 차례에 필터를 새로 두지 않는다", () =>
    {
        expect(narrowSkills(undefined, ["todo:report"], new Set(["org:없는-스킬"]))).toBeUndefined();
        expect(narrowSkills(["todo:report"], ["todo:report"], new Set())).toEqual(["todo:report"]);
    });
});
