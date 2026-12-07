import type { InstanceChoice } from "./agentsApi";
import type { Staffing } from "./projectApi";

/**
 * 프로젝트 화면 오른쪽 「에이전트」 탭의 줄(2026-11-17). 코디네이터는 늘 하모니이고 맨 위 한 줄이다. 그 아래는 이 프로젝트에 더한 에이전트이고,
 * 하모니는 이 에이전트들에게 일을 맡겨 각자 세션을 연다(그 세션은 「세션」 탭에 선다).
 *
 * ⚠ 사람은 이 탭에 서지 않는다. 프로젝트에 다른 사람이 들어오는 길은 걷을 것이다(2026-11-17, 사람의 결정).
 * ⚠ 더할 수 있는 에이전트는 아직 이 프로젝트에 없는 조직의 고용한 에이전트다. 하모니(이미 코디네이터)와 보관한 고용한 에이전트는 빠진다.
 */
export interface AgentRow
{
    readonly id: string;
    readonly name: string;
}

export interface ProjectAgents
{
    readonly coordinator: AgentRow | undefined;
    readonly members: ReadonlyArray<AgentRow>;
    readonly addable: ReadonlyArray<AgentRow>;
}

export const projectAgents = (staffing: Staffing, choices: ReadonlyArray<InstanceChoice>): ProjectAgents =>
{
    const coordinator = staffing.coordinator.type === "instance" ? { id: staffing.coordinator.instanceId, name: staffing.coordinator.name } : undefined;
    const members = staffing.members.flatMap((actor) => (actor.type === "instance" && actor.instanceId !== coordinator?.id ? [{ id: actor.instanceId, name: actor.name }] : []));
    const inside = new Set([...members.map((member) => member.id), ...(coordinator === undefined ? [] : [coordinator.id])]);

    return {
        coordinator,
        members,
        addable: choices
            .filter((choice) => choice.harmony !== true && choice.status !== "archived" && !inside.has(choice.id))
            .map((choice) => ({ id: choice.id, name: choice.name })),
    };
};
