import { instanceSource, isManaged, type AgentConfig, type AgentInstance } from "@os-playground/agents";

import type { KernelConfig } from "./config";

/**
 * 고용한 에이전트가 쓰는 정의(2026-11-23). 고용한 에이전트는 내 정의 또는 게시본의 한 버전을 가리키고(도메인의 `instanceSource`), 턴 · 트리거 · 도구 권한 ·
 * 설명처럼 정의를 읽는 자리는 모두 이 파일을 지난다. 게시본으로 고용한 것은 주인이 원본을 고쳐도 게시본의 그 버전을 읽는다.
 *
 * ⚠ 커널의 다른 모듈을 호출하지 않는다. `managed.ts` 처럼 여러 모듈이 이 파일을 호출해서, 여기서 호출하면 고리가 선다.
 */
export interface InstanceDefinition
{
    /** 지금 턴이 쓸 설정. 내 정의면 고정한 버전이나 최신, 게시본이면 고정한 버전이다 */
    readonly config: AgentConfig;
    /** 그 설정의 버전 */
    readonly version: number;
    /** 내 정의로 고용했으면 그 정의 */
    readonly agentId?: string;
    /** 게시본으로 고용했으면 그 게시본 */
    readonly listingId?: string;
    /** 마켓 게시본으로 고용했으면 그 게시본 */
    readonly marketListingId?: string;
    /** 원본 정의를 보관했는가. 게시본으로 고용한 것은 원본과 상관없이 돈다 */
    readonly archived: boolean;
}

/** 고용한 에이전트가 쓰는 정의. 가리키는 것이 없거나 다른 조직의 것이면 `undefined` 다 */
export const definitionOfInstance = async (instance: AgentInstance, config: KernelConfig): Promise<InstanceDefinition | undefined> =>
{
    const source = instanceSource(instance);

    if (source === undefined)
    {
        return undefined;
    }

    if (source.kind === "listing")
    {
        const version = await config.store.getAgentListingVersion(config.tenantId, source.listingId, source.version);

        return version === undefined ? undefined : { config: version.config, version: version.version, listingId: source.listingId, archived: false };
    }

    // ⚠ 마켓 게시본은 전역 표라 조직을 가리지 않고 읽는다. 고용한 에이전트가 심사를 통과한 버전만 가리키는 것은 DB 가 지킨다(2026-11-23)
    if (source.kind === "market")
    {
        const version = await config.store.getMarketVersion(source.listingId, source.version);

        return version === undefined ? undefined : { config: version.config, version: version.version, marketListingId: source.listingId, archived: false };
    }

    const agent = await config.store.getAgent(config.tenantId, source.agentId);

    if (agent === undefined)
    {
        return undefined;
    }

    const pinned = source.version === undefined ? undefined : await config.store.getAgentVersion(config.tenantId, agent.id, source.version);

    return { config: pinned?.config ?? agent.config, version: pinned?.version ?? agent.version, agentId: agent.id, archived: agent.archived };
};

/** 번호로 읽은 고용한 에이전트와 그 정의 */
export const instanceWithDefinition = async (id: string, config: KernelConfig): Promise<{ readonly instance: AgentInstance; readonly definition: InstanceDefinition } | undefined> =>
{
    const instance = await config.store.getAgentInstance(config.tenantId, id);
    const definition = instance === undefined ? undefined : await definitionOfInstance(instance, config);

    return instance === undefined || definition === undefined ? undefined : { instance, definition };
};

/**
 * 세션이 고정한 버전의 설정. 세션은 열 때의 버전을 적어 두고(`agentVersion`) 그 세션이 끝날 때까지 그 버전으로 돈다. 게시본으로 고용한 것이면 게시본의 그 버전이다.
 * 「업데이트」로 고용한 에이전트가 새 버전으로 옮겨도 이미 열린 세션은 그대로다(내 정의의 버전 고정과 같다).
 */
export const sessionDefinition = async (instance: AgentInstance, agentId: string | undefined, version: number, config: KernelConfig): Promise<AgentConfig | undefined> =>
{
    if (agentId === undefined && instance.listingId !== undefined)
    {
        return (await config.store.getAgentListingVersion(config.tenantId, instance.listingId, version))?.config;
    }

    if (agentId === undefined && instance.marketListingId !== undefined)
    {
        return (await config.store.getMarketVersion(instance.marketListingId, version))?.config;
    }

    const source = agentId ?? instance.agentId;

    return source === undefined ? undefined : (await config.store.getAgentVersion(config.tenantId, source, version))?.config;
};

/** 그 고용한 에이전트가 하모니(운영이 관리하는 정의)를 가리키는가. 게시본은 하모니가 아니다 */
export const isManagedInstance = async (instance: AgentInstance, config: KernelConfig): Promise<boolean> =>
{
    if (instance.agentId === undefined)
    {
        return false;
    }

    const agent = await config.store.getAgent(config.tenantId, instance.agentId);

    return agent !== undefined && isManaged(agent.config);
};
