import { describe, expect, it } from "vitest";

import { isCoordinator, isParticipant, planProject, type Actor, type ProjectStaffing } from "./roster";

/**
 * 프로젝트의 참여와 코디네이터(10단계). 팀은 2026-11-20 에 걷었다. 프로젝트는 팀 없이만 열리고 코디네이터는 늘 하모니다.
 */
const HARMONY = "harmony";

const agent = (instanceId: string): Actor => ({ type: "instance", instanceId });

const user = (userId: string): Actor => ({ type: "user", userId });

describe("프로젝트 열기", () =>
{
    it("프로젝트는 팀 없이만 열린다", () =>
    {
        // ⚠ 받는 것에 팀의 칸이 없다. 옛 창구가 팀을 실어 보내도 프로젝트를 여는 판정은 팀을 보지 않고 하모니가 맡는다
        const spec: Parameters<typeof planProject>[0] & { readonly teamIds?: ReadonlyArray<string>; readonly originTeamId?: string } = { teamIds: ["marketing"], originTeamId: "marketing" };

        expect(planProject(spec, HARMONY)).toEqual({ kind: "planned", coordinator: { type: "instance", instanceId: HARMONY } });
        expect(planProject({}, HARMONY)).toEqual({ kind: "planned", coordinator: { type: "instance", instanceId: HARMONY } });
    });

    it("코디네이터를 따로 넘기면 에이전트든 사람이든 열지 않는다(coordinator_fixed)", () =>
    {
        expect(planProject({ coordinator: agent("copy") }, HARMONY)).toEqual({ kind: "coordinator_fixed" });
        expect(planProject({ coordinator: user("minji") }, HARMONY)).toEqual({ kind: "coordinator_fixed" });
    });

    it("하모니가 없는 조직이면 열지 않는다(no_coordinator)", () =>
    {
        expect(planProject({}, undefined)).toEqual({ kind: "no_coordinator" });
    });
});

describe("프로젝트의 참여자", () =>
{
    const campaign: ProjectStaffing = { coordinator: { type: "instance", instanceId: HARMONY }, invitees: [{ ...agent("copy"), invitedAt: "2026-11-20T00:00:00.000Z" }, { ...user("minji"), invitedAt: "2026-11-20T00:00:00.000Z" }] };

    it("프로젝트에 더한 이와 코디네이터가 참여한다", () =>
    {
        expect([agent("copy"), user("minji"), agent(HARMONY)].map((actor) => isParticipant(campaign, actor))).toEqual([true, true, true]);
        expect(isParticipant(campaign, agent("stranger"))).toBe(false);
    });

    it("프로젝트의 코디네이터 에이전트가 코디네이터다. 더한 에이전트는 코디네이터가 아니다", () =>
    {
        expect(isCoordinator([campaign], agent(HARMONY))).toBe(true);
        expect(isCoordinator([campaign], agent("copy"))).toBe(false);
        expect(isCoordinator([campaign], user("minji"))).toBe(false);
    });
});
