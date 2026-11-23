import { Schema } from "effect";

import type { KernelConfig } from "../config";

import { channel, coordinated, fail, ok, reachable } from "./channel";
import { defineTool, type SystemTool } from "./registry";
import { definitionOfInstance } from "../instance-definition";

/**
 * 코디네이터가 호출할 수 있는 에이전트를 나열하는 시스템 도구(2026-11-06, 사람의 결정). 클로드 코드의 `ListAgents`(하위 에이전트 · 팀원 · 다른 세션)를
 * 끄고 그 자리에 둔다. 우리에게는 하위 에이전트가 아직 없고, 코디네이터가 일을 넘기는 이는 그 채널의 에이전트 구성원이다(`thread.open`).
 *
 * ⚠ **코디네이터만 받는다.** 채널을 주면 그 채널의 코디네이터인지, 비우면 이 세션의 청중이 볼 수 있는 채널 가운데 코디네이터인 채널 모두를 잰다.
 * ⚠ 구성원마다 이름 · 고용한 에이전트 번호 · 상태(실행되는 중 · 멈춤)와, 에이전트 정의에 적은 설명이 있으면 그 설명을 준다. 멈춘 고용한 에이전트도 보이되 일을 넘기면 열리지 않는다.
 */
const memberLine = async (instanceId: string, name: string, coordinatorId: string | undefined, config: KernelConfig): Promise<Readonly<Record<string, unknown>>> =>
{
    const instance = await config.store.getAgentInstance(config.tenantId, instanceId);
    const definition = instance === undefined ? undefined : await definitionOfInstance(instance, config);
    const description = definition?.config.description?.trim();

    return {
        name,
        instanceId,
        status: instance?.status ?? "missing",
        ...(instanceId === coordinatorId ? { coordinator: true } : {}),
        ...(description === undefined || description === "" ? {} : { description }),
    };
};

export const agentList = defineTool({
    name: "agent.list",
    description: "코디네이터가 일을 넘길 수 있는 에이전트를 나열한다. channel 을 주면 그 채널의 에이전트 구성원을, 비우면 이 에이전트가 코디네이터인 채널마다 구성원을 돌려준다. 구성원마다 이름 · 고용한 에이전트 번호 · 상태(active · paused) · 정의의 설명이 있다. 일을 넘기는 것은 thread_open 이다.",
    input: Schema.Struct({ channel: Schema.optionalKey(channel) }),
    access: "coordinator",
    readOnly: true,
    run: async (input, caller, config) =>
    {
        const channels = input.channel === undefined
            ? (await reachable(caller, config)).filter((info) => info.coordinator?.instanceId === caller.instanceId)
            : [await coordinated(input.channel, caller, config)].flatMap((info) => (info === undefined ? [] : [info]));

        if (channels.length === 0)
        {
            return fail(input.channel === undefined
                ? "이 에이전트가 코디네이터인 채널이 없어요. 코디네이터만 일을 넘길 에이전트를 볼 수 있어요."
                : "그 채널의 코디네이터가 아니거나 찾지 못한 채널이에요. project_read 를 channel 없이 호출해 내 역할을 확인해 주세요.");
        }

        return ok({
            channels: await Promise.all(channels.map(async (info) => ({
                channel: info.key,
                name: info.name,
                members: await Promise.all(info.roster.map((member) => memberLine(member.instanceId, member.name, info.coordinator?.instanceId, config))),
            }))),
        });
    },
});

export const AGENT_TOOLS: ReadonlyArray<SystemTool> = [agentList];
