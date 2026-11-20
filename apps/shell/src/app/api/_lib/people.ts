import { listAgentInstances, listPeople, type Actor, type KernelConfig, type Team } from "@os-playground/kernel";

import type { ActorNames } from "@/lib/drive";

/**
 * 창구들이 함께 쓰는 사람과 고용한 에이전트의 이름. 팀원 · 코디네이터 · 초대한 이 · 버전을 쓴 이를 화면이 호출하는 이름으로 옮긴다.
 *
 * ⚠ 사람의 이름은 그 조직의 구성원 목록에서 찾는다. 다른 조직의 사람은 이름이 없다.
 * ⚠ 이름을 찾지 못한 고용한 에이전트는 삭제한 고용한 에이전트다. 팀원 명단과 버전은 고용한 에이전트가 사라진 뒤에도 남을 수 있다.
 */
export const actorNames = async (kernel: KernelConfig): Promise<ActorNames> =>
{
    const [instances, people] = await Promise.all([listAgentInstances(kernel), listPeople(kernel)]);

    return { users: Object.fromEntries(people.map((person) => [person.userId, person.name ?? "사람"])), instances: Object.fromEntries(instances.map((instance) => [instance.id, instance.name])) };
};

export type NamedActor = Actor & { readonly name: string };

export const named = (actor: Actor, names: ActorNames): NamedActor =>
    actor.type === "user"
        ? { type: "user", userId: actor.userId, name: names.users[actor.userId] ?? "사람" }
        : { type: "instance", instanceId: actor.instanceId, name: names.instances[actor.instanceId] ?? "삭제한 고용한 에이전트" };

/** 팀 목록과 팀 머리에 서는 팀 코디네이터의 이름. 팀 코디네이터가 없으면 `null` 이다 */
export const leadName = (team: Pick<Team, "leadInstanceId">, names: ActorNames): string | null =>
    team.leadInstanceId === undefined ? null : (names.instances[team.leadInstanceId] ?? "삭제한 고용한 에이전트");
