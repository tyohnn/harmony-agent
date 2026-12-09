import { Schema } from "effect";

import { GET as agentGet } from "@/app/api/agents/[id]/route";
import { GET as agentsGet } from "@/app/api/agents/route";
import { GET as sharedGet } from "@/app/api/agent-listings/[id]/route";
import { GET as sharedListGet } from "@/app/api/agent-listings/route";
import { GET as marketGet } from "@/app/api/agent-market/[id]/route";
import { GET as marketListGet } from "@/app/api/agent-market/route";
import { GET as marketReviewGet } from "@/app/api/agent-market/review/route";
import { GET as appCatalogGet } from "@/app/api/apps/catalog/route";
import { GET as computerGet } from "@/app/api/deployments/[id]/computer/route";
import { GET as environmentsGet } from "@/app/api/environments/route";
import { GET as memoryGet } from "@/app/api/instances/[id]/memory/route";
import { GET as instanceGet } from "@/app/api/instances/[id]/route";
import { AgentDetail, AgentRow, MarketAgent, MarketAgentRow, MarketReviewRow, MemoryView, SharedAgent, SharedAgentRow } from "@/lib/agentsApi";
import { AppCatalogRow } from "@/lib/appCatalog";
import { DeploymentDetail } from "@/lib/deploymentsApi";
import { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";
import { isManagedDefinition, orgDefinitions } from "@/lib/managedAgent";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 에이전트 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못하면(없거나 볼 수 없는 에이전트 · 고용한 에이전트) `undefined` 다. 화면은 「없어요」를 세운다. 목록은 읽지 못하면 비어 있다.
 * ⚠ 에이전트 정의의 목록에 하모니는 서지 않고, 하모니의 에이전트 정의 하나도 없는 것과 같다(2026-11-19, `orgDefinitions` · `isManagedDefinition`).
 *    창구는 그대로 싣는다. 커넥터를 쓰는 에이전트와 프로젝트의 「앱」 탭(코디네이터가 싣는 앱)이 하모니의 에이전트 정의를 읽는다.
 */
export const loadAgentList = async (): Promise<ReadonlyArray<AgentRow>> =>
{
    const sent = await readRoute(Schema.Array(AgentRow), agentsGet, paths.agentsApi(), { params: {} });

    return sent.ok ? orgDefinitions(sent.value) : [];
};

/** 우리 조직에 공유된 에이전트(2026-11-23). 읽지 못하면 비어 있다 */
export const loadSharedAgents = async (): Promise<ReadonlyArray<SharedAgentRow>> =>
{
    const sent = await readRoute(Schema.Array(SharedAgentRow), sharedListGet, paths.agentListingsApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

/** 공유된 에이전트 하나(고용 화면). 없거나 볼 수 없으면 `undefined` 다 */
export const loadSharedAgent = async (id: string): Promise<SharedAgent | undefined> =>
{
    const sent = await readRoute(SharedAgent, sharedGet, paths.sharedAgentApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 마켓플레이스에 서 있는 에이전트(2026-11-23). 운영이 올린 것도 선다. 읽지 못하면 비어 있다 */
export const loadMarketAgents = async (): Promise<ReadonlyArray<MarketAgentRow>> =>
{
    const sent = await readRoute(Schema.Array(MarketAgentRow), marketListGet, paths.agentMarketApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

/** 마켓플레이스의 에이전트 하나(고용 화면). 없거나 볼 수 없으면 `undefined` 다 */
export const loadMarketAgent = async (id: string): Promise<MarketAgent | undefined> =>
{
    const sent = await readRoute(MarketAgent, marketGet, paths.marketAgentApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 심사를 기다리는 마켓 게시본. 심사자가 아니면(403) `undefined` 다 */
export const loadMarketReview = async (): Promise<ReadonlyArray<MarketReviewRow> | undefined> =>
{
    const sent = await readRoute(Schema.Array(MarketReviewRow), marketReviewGet, paths.marketReviewApi(), { params: {} });

    return sent.ok ? sent.value : undefined;
};

export const loadAgentDetail = async (id: string): Promise<AgentDetail | undefined> =>
{
    const sent = await readRoute(AgentDetail, agentGet, paths.agentApi(id), { params: { id } });

    return sent.ok && !isManagedDefinition(sent.value.agent) ? sent.value : undefined;
};

export const loadDeploymentDetail = async (id: string): Promise<DeploymentDetail | undefined> =>
{
    const sent = await readRoute(DeploymentDetail, instanceGet, paths.instanceApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 조직의 환경 목록(환경 선택기가 처음 그리는 줄). 읽지 못하면 비어 있다 */
export const loadEnvironmentList = async (): Promise<ReadonlyArray<EnvironmentRow>> =>
{
    const sent = await readRoute(Schema.Array(EnvironmentRow), environmentsGet, paths.environmentsApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

/** 고용한 에이전트의 컴퓨터(지금 환경 · 실행된 설정 · 맞는지). 읽지 못하면 `undefined` 다 */
export const loadComputerView = async (id: string): Promise<ComputerView | undefined> =>
{
    const sent = await readRoute(ComputerView, computerGet, paths.deploymentComputerApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 조직이 설치한 앱마다 앱 카드의 값(이름 · 로고 · 도구와 스킬의 이름, 에이전트 정의의 「앱」 칸과 원본 보기). 읽지 못하면 비어 있다 */
export const loadAppCatalog = async (): Promise<ReadonlyArray<AppCatalogRow>> =>
{
    const sent = await readRoute(Schema.Array(AppCatalogRow), appCatalogGet, paths.appCatalogApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

/** 고용한 에이전트의 메모리 저장소와 기억 파일들. 읽지 못하면 `undefined` 다 */
export const loadInstanceMemory = async (id: string): Promise<MemoryView | undefined> =>
{
    const sent = await readRoute(MemoryView, memoryGet, paths.instanceMemoryApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};
