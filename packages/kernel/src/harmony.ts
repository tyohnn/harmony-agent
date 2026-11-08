import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { harmonyConfig, HARMONY_NAME, isHarmony, type Agent, type Instance } from "@os-playground/agents";

import { startComputer } from "./computers";
import type { KernelConfig } from "./config";
import { defaultEnvironmentOf } from "./environments";
import { homesDir } from "./instances";

/**
 * 하모니의 고용과 찾기(2026-11-08, `docs/decisions/2026-11-08-배포-없이-연-세션을-걷고-기본-에이전트-하모니와의-DM-으로-두며-DM-은-채널-모양이다.md`).
 *
 * ⚠ **하모니는 조직이 처음 설 때 `foundTenant` 가 이 함수로 고용한다.** 조직이 쓰는 고용(`hire`)은 운영이 관리하는 정의를 거절하므로 이 길만 하모니를 세운다.
 * ⚠ 홈 폴더는 펼치지 않는다. 옛 홈은 컴퓨터와 배포 카드만 가리키고 세션은 자리의 작업 폴더에서 일한다(`seats.ts`).
 * ⚠ 다시 불러도 하나다. 보관하지 않은 하모니의 배포가 있으면 그것을 돌려준다. 동시에 두 번 부르면 둘이 설 수 있으나, 부르는 곳이
 *    조직을 세울 때(`foundTenant`)뿐이라 잠그지 않았다.
 */
const harmonyAgent = async (config: KernelConfig): Promise<Agent | undefined> =>
    (await config.store.listAgents(config.tenantId)).find((each) => isHarmony(each.config) && !each.archived);

export const harmonyOf = async (config: KernelConfig): Promise<Instance | undefined> =>
{
    const agent = await harmonyAgent(config);

    return agent === undefined ? undefined : (await config.store.listInstances(config.tenantId, agent.id)).find((instance) => instance.status !== "archived");
};

export const ensureHarmony = async (config: KernelConfig, now: Date): Promise<Instance | undefined> =>
{
    const existing = await harmonyOf(config);

    if (existing !== undefined)
    {
        return existing;
    }

    const agent = await harmonyAgent(config)
        ?? await config.store.createAgent(config.tenantId, { id: randomUUID(), config: harmonyConfig(), now: now.toISOString() });
    const environment = await defaultEnvironmentOf(config, now);
    const memory = await config.store.createMemoryStore(config.tenantId, { id: randomUUID(), name: HARMONY_NAME, description: `「${HARMONY_NAME}」의 기억`, createdAt: now.toISOString() });
    const id = randomUUID();
    const hired = await config.store.hire(config.tenantId, {
        id,
        agentId: agent.id,
        name: HARMONY_NAME,
        home: join(homesDir(), id),
        memoryStoreId: memory.id,
        hiredAt: now.toISOString(),
        environmentId: environment.id,
    });

    if (hired !== undefined)
    {
        await startComputer(hired.id, config, { fresh: true, now }).catch((error: unknown) => console.error(`[kernel] 하모니의 컴퓨터를 세우지 못했어요(${hired.id})`, error));
    }

    return hired;
};
