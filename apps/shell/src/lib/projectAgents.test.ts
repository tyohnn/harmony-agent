import { describe, expect, it } from "vitest";

import { projectAgents } from "./projectAgents";

const choice = (id: string, name: string, extra: { readonly harmony?: boolean; readonly status?: "active" | "paused" | "archived" } = {}) => ({
    id,
    name,
    agentId: `a-${id}`,
    agentName: name,
    version: 1,
    status: extra.status ?? "active" as const,
    model: "haiku-5.5",
    ...(extra.harmony === undefined ? {} : { harmony: extra.harmony }),
});

describe("프로젝트의 에이전트", () =>
{
    const staffing = {
        teams: [],
        coordinator: { type: "instance" as const, instanceId: "d-h", name: "하모니" },
        invitees: [{ type: "instance" as const, instanceId: "d-1", name: "리서처" }],
        members: [
            { type: "user" as const, userId: "u-1", name: "김지수" },
            { type: "instance" as const, instanceId: "d-h", name: "하모니" },
            { type: "instance" as const, instanceId: "d-1", name: "리서처" },
        ],
        candidates: [],
        editable: true,
    };
    const choices = [choice("d-h", "하모니", { harmony: true }), choice("d-1", "리서처"), choice("d-2", "카피라이터"), choice("d-3", "옛 에이전트", { status: "archived" }), choice("d-4", "쉬는 에이전트", { status: "paused" })];
    const agents = projectAgents(staffing, choices);

    it("코디네이터는 하모니 한 줄로 맨 위에 서고, 구성원 에이전트 줄에는 다시 서지 않는다. 사람은 에이전트 탭에 서지 않는다", () =>
    {
        expect(agents.coordinator).toEqual({ id: "d-h", name: "하모니" });
        expect(agents.members).toEqual([{ id: "d-1", name: "리서처" }]);
    });

    it("더할 수 있는 에이전트는 아직 이 프로젝트에 없는 조직의 고용한 에이전트이고, 하모니와 보관한 에이전트는 빠진다. 일시 중지한 고용한 에이전트는 더할 수 있다", () =>
    {
        expect(agents.addable).toEqual([{ id: "d-2", name: "카피라이터" }, { id: "d-4", name: "쉬는 에이전트" }]);
    });
});
