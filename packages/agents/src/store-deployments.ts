import type { DeploymentStatus, PausedReason } from "./deployment";
import type { DeploymentToolPermissions } from "./deployment-tools";

/**
 * 고용한 에이전트(`os.agent_instance`, 2026-11-19 전의 이름은 「배포된 에이전트」). 칸은 Managed Agents 의 배포를 따른다: 에이전트와 고정한
 * 버전(없으면 최신) · 초기 메시지 · 예산. 여기에 우리 것인 홈 폴더와 메모리 저장소를 더한다. 스케줄러 · 웹훅 · 앱 이벤트는 프로젝트의 트리거가 갖는다(2026-11-18).
 */
export interface AgentInstance
{
    readonly id: string;
    readonly tenantId: string;
    /**
     * 내 정의로 고용했으면 그 정의. 게시본으로 고용했으면 비고 `listingId` 가 찬다(2026-11-23, `agent-listing.ts`). 둘 가운데 하나만 찬다
     * (표 `os.agent_instance` 의 `agent_instance_source_check`)
     */
    readonly agentId?: string;
    /** 게시본으로 고용했으면 그 게시본. 그때 `agentVersion` 은 게시본의 버전이고 늘 있다 */
    readonly listingId?: string;
    /** 마켓 게시본으로 고용했으면 그 게시본(2026-11-23, `agent-market.ts`). 다른 조직이 올린 것일 수 있다. 그때 `agentVersion` 은 심사를 통과한 버전이고 늘 있다 */
    readonly marketListingId?: string;
    /**
     * 고정한 버전. 내 정의면 그 정의의 버전이고 없으면 세션을 열 때의 최신 버전을 쓴다. 게시본이면 그 게시본의 버전이고 「업데이트」만 옮긴다
     */
    readonly agentVersion?: number;
    /** 실행마다 에이전트에게 보내는 첫 메시지(Managed Agents 의 initial_events 의 user.message) */
    readonly initialMessage?: string;
    /** 한 세션의 예산(달러). 넘으면 세션을 멈춘다 */
    readonly budgetUsd?: number;
    /** 처음에는 활성이다. 멈추면 앱이 청한 재실행이 실행하지 않고, 보관하면 더 바꾸지 못한다 */
    readonly status: DeploymentStatus;
    readonly pausedReason?: PausedReason;
    /** 상태를 마지막으로 바꾼 때. 되살린 뒤에는 그다음 예약 시각부터 실행된다 */
    readonly statusChangedAt?: string;
    readonly name: string;
    /**
     * 고용한 에이전트가 가리키는 환경. 컴퓨터의 규격이다. 같은 에이전트 정의라도 고용한 에이전트마다 다른 환경을 줄 수 있다(에이전트는 환경을 가리키지 않는다).
     * 비었으면 그 턴의 실행 주체의 기본 환경으로 돈다(하모니 · 환경 없이 고용한 줄, 2026-11-19)
     */
    readonly environmentId?: string;
    /** 인스턴스의 홈 폴더. 세션마다 새로 펼치지 않고 같은 폴더에서 일한다 */
    readonly home: string;
    readonly memoryStoreId: string;
    readonly hiredAt: string;
    /**
     * 고용한 사람(2026-11-20, `agent-owner.ts`). 고용한 에이전트는 고용한 사람의 것이라 그 사람만 보고 움직이며 그 에이전트 공간을 읽고 쓴다.
     * 없는 것은 하모니의 내부 줄뿐이다. 표 `os.agent_instance` 의 `hired_by` 와 짝이다(`20261121000000_person_agent.sql`)
     */
    readonly hiredBy?: string;
    /**
     * 기본 제공 도구와 에이전트 정의의 앱 도구마다의 권한(2026-11-18, `deployment-tools.ts`). 정한 것이 없으면 칸이 없고 모두 자동이다.
     * 표 `os.agent_instance` 의 `tool_permissions`(jsonb, 비면 `{}`)와 짝이다
     */
    readonly toolPermissions?: DeploymentToolPermissions;
}

/** 고용할 때 받는 칸. 상태는 활성으로 선다 */
export type NewAgentInstance = Omit<AgentInstance, "tenantId" | "status" | "pausedReason" | "statusChangedAt" | "toolPermissions">;

export interface AgentInstancePatch
{
    readonly status?: DeploymentStatus;
    /** `null` 이면 이유를 삭제한다 */
    readonly pausedReason?: PausedReason | null;
    /** 가리킬 환경을 바꾼다. 그 테넌트의 보관하지 않은 환경이어야 한다 */
    readonly environmentId?: string;
    /** 도구 권한을 통째로 바꾼다. 빈 객체면 모두 자동으로 돌아가 칸이 빠진다 */
    readonly toolPermissions?: DeploymentToolPermissions;
    /** 게시본으로 고용한 줄을 그 게시본의 다른 버전으로 옮긴다(「업데이트」). 내 정의로 고용한 줄이거나 그 게시본에 없는 버전이면 바꾸지 않는다 */
    readonly agentVersion?: number;
}

/**
 * Store 포트 가운데 고용한 에이전트(인스턴스). 실행 기록은 2026-11-19 에 지웠다. `Store` 가 이 포트를 함께 든다. 스케줄러 · 들어오는 웹훅 · 앱 이벤트는 프로젝트의 트리거다(`store-project-triggers.ts`).
 */
export interface DeploymentStore
{
    /**
     * 환경을 적었으면 그 테넌트의 보관하지 않은 환경이어야 고용한다. 정의(`agentId`)나 게시본과 그 버전(`listingId` · `agentVersion`)이나 마켓 게시본과 심사를 통과한 그 버전(`marketListingId`) 가운데 하나만
     * 가리키고, 그것이 그 테넌트에 있어야 한다. 아니면 `undefined` 다. 게시 중인지는 커널이 본다.
     * 운영이 관리하는 정의(하모니)의 내부 줄은 조직마다 표시 하나에 보관하지 않은 것 하나다(2026-11-24). 이미 있으면 새로 세우지 않고 있던 것을 돌려준다
     */
    hire(tenantId: string, instance: NewAgentInstance): Promise<AgentInstance | undefined>;
    getAgentInstance(tenantId: string, id: string): Promise<AgentInstance | undefined>;
    /** 고용한 차례다. `hiredBy` 를 주면 그 사람이 고용한 줄만 돌려준다(2026-11-20). `agentId` 를 주면 그 정의로 고용한 줄만이다(게시본으로 고용한 줄은 들지 않는다) */
    listAgentInstances(tenantId: string, agentId?: string, hiredBy?: string): Promise<ReadonlyArray<AgentInstance>>;
    /**
     * 상태 · 이유 · 환경 · 도구 권한 · 게시본의 버전을 바꾼다. 상태를 주면 그 시각을 적는다. 보관한 고용한 에이전트는 바꾸지 않고 `archived` 를 돌려준다.
     * 그 테넌트의 보관하지 않은 환경이 아니면 바꾸지 않고 `undefined` 다
     */
    updateAgentInstance(tenantId: string, id: string, patch: AgentInstancePatch, now: string): Promise<AgentInstance | "archived" | undefined>;
}
