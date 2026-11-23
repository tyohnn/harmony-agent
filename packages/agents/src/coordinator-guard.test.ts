import { describe, expect, it } from "vitest";

import { archiveVerdict } from "./coordinator-guard";
import type { AgentActor, ProjectStaffing } from "./roster";

/**
 * 코디네이터를 지키는 막기(2026-11-06, 사람의 결정). 코디네이터가 없는 채널이 생기지 않게, 코디네이터를 맡은 고용한 에이전트는 보관하지 못한다.
 * 팀 코디네이터와 연 팀의 막기는 2026-11-20 에 팀과 함께 걷었다.
 */
const at = "2026-11-06T00:00:00.000Z";

const agent = (instanceId: string): AgentActor => ({ type: "instance", instanceId });

const project = (id: string, coordinator: string, invitees: ReadonlyArray<string> = []): ProjectStaffing & { readonly id: string } => ({
    id,
    coordinator: agent(coordinator),
    invitees: invitees.map((instanceId) => ({ ...agent(instanceId), invitedAt: at })),
});

const campaign = project("campaign", "카피", ["그림"]);

describe("고용한 에이전트 보관", () =>
{
    it("프로젝트의 코디네이터인 고용한 에이전트는 보관하지 못하고, 맡은 프로젝트를 모두 돌려준다", () =>
    {
        const launch = project("launch", "카피");

        expect(archiveVerdict("카피", [campaign])).toEqual({ kind: "coordinating", channels: [{ kind: "project", projectId: "campaign" }] });
        expect(archiveVerdict("카피", [campaign, launch])).toEqual({ kind: "coordinating", channels: [{ kind: "project", projectId: "campaign" }, { kind: "project", projectId: "launch" }] });
    });

    it("어느 채널의 코디네이터도 아닌 고용한 에이전트는 프로젝트에 더해져 있어도 보관할 수 있다", () =>
    {
        expect(archiveVerdict("그림", [campaign])).toEqual({ kind: "allowed" });
    });
});
