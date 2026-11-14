import { Schema } from "effect";

import { GET as agentGet } from "@/app/api/agents/[id]/route";
import { GET as agentsGet } from "@/app/api/agents/route";
import { GET as appEventsGet } from "@/app/api/deployments/[id]/app-events/route";
import { GET as computerGet } from "@/app/api/deployments/[id]/computer/route";
import { GET as environmentsGet } from "@/app/api/environments/route";
import { GET as memoryGet } from "@/app/api/instances/[id]/memory/route";
import { GET as instanceGet } from "@/app/api/instances/[id]/route";
import { GET as toolPermissionsGet } from "@/app/api/tool-permissions/route";
import { AgentDetail, AgentRow, AppEventChoice, MemoryView } from "@/lib/agentsApi";
import { DeploymentDetail } from "@/lib/deploymentsApi";
import { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";
import { AllToolPermissions, type TenantToolPermissions } from "@/lib/toolPermissionsApi";

import { readRoute } from "../../_lib/route";

/**
 * 에이전트 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못하면(없거나 볼 수 없는 에이전트 · 배포) `undefined` 다. 화면은 「없어요」를 세운다. 목록은 읽지 못하면 비어 있다.
 */
export const loadAgentList = async (): Promise<ReadonlyArray<AgentRow>> =>
{
    const sent = await readRoute(Schema.Array(AgentRow), agentsGet, paths.agentsApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

export const loadAgentDetail = async (id: string): Promise<AgentDetail | undefined> =>
{
    const sent = await readRoute(AgentDetail, agentGet, paths.agentApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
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

/** 배포의 컴퓨터(지금 환경 · 실행된 설정 · 맞는지). 읽지 못하면 `undefined` 다 */
export const loadComputerView = async (id: string): Promise<ComputerView | undefined> =>
{
    const sent = await readRoute(ComputerView, computerGet, paths.deploymentComputerApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 조직의 모든 설치한 앱의 도구 정책(에이전트 구성의 MCP 서버 줄이 조직 한계를 보인다). 읽지 못하면 비어 있다 */
export const loadTenantToolPermissions = async (): Promise<TenantToolPermissions> =>
{
    const sent = await readRoute(AllToolPermissions, toolPermissionsGet, paths.toolPermissionsApi(), { params: {} });

    return sent.ok ? sent.value.apps : [];
};

/** 배포가 구독할 수 있는 앱의 이벤트와 지금의 구독. 읽지 못하면 `undefined` 다 */
export const loadAppEventChoices = async (id: string): Promise<ReadonlyArray<AppEventChoice> | undefined> =>
{
    const sent = await readRoute(Schema.Array(AppEventChoice), appEventsGet, paths.deploymentAppEventsApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};

/** 배포의 메모리 저장소와 기억 파일들. 읽지 못하면 `undefined` 다 */
export const loadInstanceMemory = async (id: string): Promise<MemoryView | undefined> =>
{
    const sent = await readRoute(MemoryView, memoryGet, paths.instanceMemoryApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};
