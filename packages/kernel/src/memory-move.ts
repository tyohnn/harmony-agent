import { randomUUID } from "node:crypto";

import { channelOfKey, MEMORY_FOLDER, mediaTypeOf, type FileAuthor, type Memory, type MemoryActor, type SpaceScope } from "@os-playground/agents";

import type { KernelConfig } from "./config";
import { textBytes, writeSpaceFile } from "./drive-bytes";
import { isManagedDeployment } from "./managed";

/**
 * 옛 기억(`os.memory`, 12b 의 범위 키)을 메모리 공간으로 옮긴다(2026-11-06). 옮긴 뒤로는 옛 표를 쓰지 않고, 표를 삭제하는 일은 다음 마이그레이션의 몫이다.
 *
 * | 옛 범위 | 옮기는 자리 |
 * |---|---|
 * | `org`(범위 없이 적은 지난 기억도) | 그 고용한 에이전트의 에이전트 공간 `memory/<경로>` |
 * | `person:<사람>` | 그 사람과 그 고용한 에이전트의 DM 공간 `memory/<경로>` |
 * | `team:<번호>` · `project:<번호>` | 그 공간의 `memory/<고용한 에이전트 번호>/<경로>`. 같은 채널의 다른 고용한 에이전트와 겹치지 않는다 |
 *
 * ⚠ **옮긴 자리에 버전이 하나라도 있으면 옮기지 않는다.** 삭제한 파일도 버전이 남으므로, 사람이나 에이전트가 삭제한 메모리가 되살아나지 않는다. 그래서 다시
 *    호출해도 안전하고, 처음 읽을 때(`memory-context.ts`)와 스크립트(`scripts/move-memory.mjs`)가 같은 길을 쓴다.
 * ⚠ 쓴 이는 그 기억의 마지막 버전을 쓴 이다(세션이면 그 고용한 에이전트를 함께 적는다). 판정은 지나지 않는다. 옮기는 자리는 그 기억이 이미 보이던 범위 그대로다.
 * ⚠ **하모니의 옛 기억은 옮기지 않는다**(2026-11-19). 하모니에게는 에이전트 공간이 없어 옮길 자리가 없고, 커널의 이 길이 판정 없이 그 공간을 다시 세우면 안 된다.
 * ⚠ 비공개 채널의 범위는 그 채널의 공간으로 가서 그 채널을 보는 사람이 그대로 본다. 공개 채널의 범위는 12b 에 없었다(공개는 조직 공개로 적혔다).
 */
const done = new Set<string>();

/** 옛 범위의 키와 경로를 옮길 자리로 */
const targetOf = (memory: Memory, instanceId: string): { readonly scope: SpaceScope; readonly path: string } | undefined =>
{
    const key = memory.scope;

    if (key === "org" || key === "")
    {
        return { scope: { kind: "agent", instanceId }, path: `${MEMORY_FOLDER}/${memory.path}` };
    }

    if (key.startsWith("person:"))
    {
        return { scope: { kind: "dm", instanceId, userId: key.slice("person:".length) }, path: `${MEMORY_FOLDER}/${memory.path}` };
    }

    const channel = channelOfKey(key);

    if (channel === undefined)
    {
        return undefined;
    }

    return {
        scope: channel.kind === "team" ? { kind: "team", teamId: channel.teamId } : { kind: "project", projectId: channel.projectId },
        path: `${MEMORY_FOLDER}/${instanceId}/${memory.path}`,
    };
};

const authorOf = (actor: MemoryActor | undefined, instanceId: string): FileAuthor =>
{
    switch (actor?.type)
    {
        case "user_actor":
            return { type: "user_actor", userId: actor.userId };
        case "app_actor":
            return { type: "app_actor", appId: actor.appId };
        case "session_actor":
            return { type: "session_actor", sessionId: actor.sessionId, instanceId };
        case undefined:
            return { type: "session_actor", sessionId: "memory-move", instanceId };
    }
};

/** 그 고용한 에이전트의 옛 기억을 옮긴다. 옮긴 수를 돌려준다. 한 프로세스에서 고용한 에이전트마다 한 번만 DB 를 훑는다 */
export const moveOldMemory = async (instanceId: string, config: KernelConfig, now: Date = new Date()): Promise<number> =>
{
    const key = `${config.tenantId}:${instanceId}`;

    if (done.has(key))
    {
        return 0;
    }

    const instance = await config.store.getAgentInstance(config.tenantId, instanceId);
    const memories = instance === undefined || await isManagedDeployment(instanceId, config) ? [] : await config.store.listMemories(config.tenantId, instance.memoryStoreId);
    let moved = 0;

    for (const memory of memories)
    {
        const target = targetOf(memory, instanceId);
        const space = target === undefined ? undefined : await config.store.ensureSpace(config.tenantId, { id: randomUUID(), scope: target.scope, createdAt: now.toISOString() });

        if (target === undefined || space === undefined || (await config.store.driveFileVersions(config.tenantId, space.id, target.path)).length > 0)
        {
            continue;
        }

        const last = (await config.store.memoryVersions(config.tenantId, memory.storeId, memory.path, memory.scope)).at(-1);
        const written = await writeSpaceFile(space.id, { path: target.path, bytes: textBytes(memory.content), mediaType: mediaTypeOf(target.path), baseVersion: 0 }, authorOf(last?.actor, instanceId), config, now);

        moved += typeof written === "object" ? 1 : 0;
    }

    done.add(key);

    return moved;
};

/** 그 조직의 모든 고용한 에이전트의 옛 기억을 옮긴다. 옮기는 스크립트가 조직마다 호출한다 */
export const moveAllOldMemory = async (config: KernelConfig): Promise<number> =>
{
    let moved = 0;

    for (const instance of await config.store.listAgentInstances(config.tenantId))
    {
        moved += await moveOldMemory(instance.id, config);
    }

    return moved;
};

/** 테스트가 같은 프로세스에서 다시 옮기게 한다 */
export const forgetMoved = (): void => done.clear();
