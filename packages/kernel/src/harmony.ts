import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { harmonyConfig, HARMONY_NAME, isHarmony, type Agent, type AgentInstance } from "@os-playground/agents";

import { startComputer } from "./computers";
import type { KernelConfig } from "./config";
import { homesDir } from "./instances";

/**
 * 하모니의 고용과 찾기(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **하모니는 운영이 중앙에서 만든 에이전트이고 고용한 에이전트로 보이지 않는다**(2026-11-19). 여기서 세우는 조직마다의 에이전트 정의와 내부 줄(agent_instance)은
 *    세션 · 메모리 · 작업 폴더 · 자리가 가리키는 구현이다. 화면은 이 줄을 열지 않고 창구는 바꾸려 하면 `managed` 로 거절한다.
 *
 * ⚠ **하모니는 조직이 처음 설 때 `foundTenant` 가 이 함수로 고용한다.** 조직이 쓰는 고용(`hire`)은 운영이 관리하는 에이전트 정의를 거절하므로 이 길만 하모니를 세운다.
 * ⚠ 홈 폴더는 펼치지 않는다. 옛 홈은 컴퓨터와 고용한 에이전트 카드만 가리키고 세션은 자리의 작업 폴더에서 일한다(`seats.ts`).
 * ⚠ 다시 호출해도 하나다. 보관하지 않은 하모니의 내부 줄(agent_instance)이 있으면 그것을 돌려준다.
 * ⚠ **하모니는 조직마다 하나를 DB 가 지킨다**(2026-11-24). 서버가 뜰 때의 맞추기를 기다리지 않게 되어, 맞추기와 사람의 길(프로젝트 열기 · 조직 만들기 ·
 *    초대 받기)이 겹치면 둘이 함께 고용할 수 있었다. 운영이 관리하는 정의와 그 내부 줄은 조직마다 하나이고(`agent_managed_unique` ·
 *    `agent_instance_managed_unique`, 메모리 · 파일 DB 도 같다), 함께 세우면 DB 가 이긴 쪽의 줄을 돌려준다. 기본 프로젝트의 `project_default_unique` 와 같은 꼴이다.
 *    컴퓨터는 이 부름이 세운 줄일 때만 띄운다.
 * ⚠ 팀과 「전체」 팀은 2026-11-20 에 걷었다. 하모니와 이야기하는 자리는 사람마다의 기본 프로젝트다(`default-projects.ts`).
 * ⚠ **하모니는 모든 프로젝트의 코디네이터다**(2026-11-17). 프로젝트를 열 때 하모니가 맡고(`openProject`), 옛 프로젝트도 여기서 맞춘다.
 */
const harmonyAgent = async (config: KernelConfig): Promise<Agent | undefined> =>
    (await config.store.listAgents(config.tenantId)).find((each) => isHarmony(each.config) && !each.archived);

export const harmonyOf = async (config: KernelConfig): Promise<AgentInstance | undefined> =>
{
    const agent = await harmonyAgent(config);

    return agent === undefined ? undefined : (await config.store.listAgentInstances(config.tenantId, agent.id)).find((instance) => instance.status !== "archived");
};

/**
 * 하모니의 내부 줄과 그 정의(2026-11-20). 하모니는 어느 사람의 것도 아니라 사람이 부르는 목록(`listAgentInstances` · `listAgents`)에 서지 않는다.
 * 사이드바의 하모니 자리 · 받는 이처럼 하모니를 가리켜 여는 창구가 이것으로 따로 싣는다. 보관한 하모니는 없는 것이다.
 */
export const harmonyEntry = async (config: KernelConfig): Promise<{ readonly instance: AgentInstance; readonly agent: Agent } | undefined> =>
{
    const agent = await harmonyAgent(config);
    const instance = agent === undefined ? undefined : (await config.store.listAgentInstances(config.tenantId, agent.id)).find((row) => row.status !== "archived");

    return agent === undefined || instance === undefined ? undefined : { instance, agent };
};

/**
 * 조직의 모든 프로젝트의 코디네이터를 하모니로 맞춘다(2026-11-17). 프로젝트의 코디네이터는 늘 하모니라, 그 전에 다른 고용한 에이전트가 맡던 옛 프로젝트도 서버가 뜰 때 옮긴다.
 * 이미 하모니면 아무것도 바꾸지 않는다(멱등).
 *
 * ⚠ 옛 코디네이터의 채널 세션은 그대로 남는다. 가운데의 대화는 하모니의 새 채널 세션으로 다시 시작한다.
 */
const coordinateProjects = async (harmony: AgentInstance, config: KernelConfig): Promise<void> =>
{
    for (const project of await config.store.listProjects(config.tenantId))
    {
        if (project.coordinator.instanceId !== harmony.id)
        {
            await config.store.setProjectCoordinator(config.tenantId, project.id, { type: "instance", instanceId: harmony.id });
        }
    }
};

const hireHarmony = async (config: KernelConfig, now: Date): Promise<AgentInstance | undefined> =>
{
    const agent = await harmonyAgent(config)
        ?? await config.store.createAgent(config.tenantId, { id: randomUUID(), config: harmonyConfig(), now: now.toISOString() });
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: HARMONY_NAME, description: `「${HARMONY_NAME}」의 기억`, createdAt: now.toISOString() });
    const id = randomUUID();
    const hired = await config.store.hire(config.tenantId, {
        id,
        agentId: agent.id,
        name: HARMONY_NAME,
        home: join(homesDir(), id),
        memoryStoreId: memory.id,
        hiredAt: now.toISOString(),
    });

    // ⚠ 함께 고용했으면 DB 가 이긴 쪽의 줄을 돌려준다. 그 줄의 컴퓨터는 이긴 쪽이 띄운다
    if (hired !== undefined && hired.id === id)
    {
        await startComputer(hired.id, config, { fresh: true, now }).catch((error: unknown) => console.error(`[kernel] 하모니의 컴퓨터를 세우지 못했어요(${hired.id})`, error));
    }

    return hired;
};

/**
 * 하모니의 지침을 운영이 정한 지금의 지침(`harmonyConfig`)으로 맞춘다(2026-11-23). 지침은 정의를 처음 세울 때만 실려, 그 뒤 운영이 지침을 고쳐도(보드 지침 한 줄)
 * 옛 조직의 하모니에는 실리지 않았다. 다르면 새 버전을 더하고 같으면 아무것도 바꾸지 않는다(멱등). 지침만 맞추고 다른 칸은 두며, 이미 열린 세션은 연 때의 버전으로 돈다.
 *
 * ⚠ 되돌리기 쉬운 쪽이다. 운영이 지침을 되돌리면 다음에 서버가 뜰 때 그 지침이 새 버전으로 다시 실린다. 버전의 내력은 지우지 않는다.
 */
const syncHarmonySystem = async (config: KernelConfig, now: Date): Promise<void> =>
{
    const agent = await harmonyAgent(config);
    const system = harmonyConfig().system;

    if (agent !== undefined && agent.config.system !== system)
    {
        await config.store.updateAgent(config.tenantId, agent.id, { ...agent.config, system }, now.toISOString());
    }
};

/** 하모니를 고용하고 프로젝트의 코디네이터까지 맞춘다. 다시 호출해도 하나다(멱등) */
export const ensureHarmony = async (config: KernelConfig, now: Date): Promise<AgentInstance | undefined> =>
{
    const harmony = await harmonyOf(config) ?? await hireHarmony(config, now);

    if (harmony !== undefined)
    {
        await syncHarmonySystem(config, now);
        await coordinateProjects(harmony, config);
    }

    return harmony;
};
