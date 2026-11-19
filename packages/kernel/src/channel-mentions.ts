import { isManaged, mentionCandidatesOf, type ChannelMentionCandidate, type ChannelScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 채널 입력칸의 `@` 후보(2026-11-09). 호출하는 사람의 자리에서 구성원 에이전트 · 구성원 사람 · 채널에 없는 에이전트를 선택한다. 규칙은 도메인의
 * `mentionCandidatesOf` 가 갖고, 여기서는 DB 를 읽어 넘기기만 한다.
 *
 * ⚠ 볼 수 없는 채널인지는 호출하는 쪽(`channelFeed`)이 먼저 가린다.
 */
export const channelMentionCandidates = async (channel: ChannelScope, config: KernelConfig): Promise<ReadonlyArray<ChannelMentionCandidate>> =>
{
    const [members, instances, teams, projects, agents] = await Promise.all([
        config.store.listMembers(config.tenantId),
        config.store.listAgentInstances(config.tenantId),
        config.store.listTeams(config.tenantId),
        config.store.listProjects(config.tenantId),
        config.store.listAgents(config.tenantId),
    ]);
    const managed = new Set(agents.filter((agent) => isManaged(agent.config)).map((agent) => agent.id));
    const project = channel.kind === "project" ? projects.find((each) => each.id === channel.projectId) : undefined;

    return mentionCandidatesOf({
        principal: config.principal,
        channel,
        roster: { members, instanceIds: instances.map((instance) => instance.id), teams, projects },
        people: members.map((member) => ({ userId: member.userId, name: member.name ?? "사람" })),
        deployments: instances.map((instance) => ({ instanceId: instance.id, name: instance.name, status: instance.status, managed: managed.has(instance.agentId) })),
        ...(project === undefined ? {} : { project }),
    });
};
