import { Schema } from "effect";

import { GET as agentGet } from "@/app/api/agents/[id]/route";
import { GET as agentsGet } from "@/app/api/agents/route";
import { GET as computerGet } from "@/app/api/deployments/[id]/computer/route";
import { GET as environmentsGet } from "@/app/api/environments/route";
import { GET as instanceGet } from "@/app/api/instances/[id]/route";
import { AgentDetail, AgentRow } from "@/lib/agentsApi";
import { DeploymentDetail } from "@/lib/deploymentsApi";
import { ComputerView, EnvironmentRow } from "@/lib/environmentsApi";
import { paths } from "@/lib/paths";

import { readRoute } from "../../_lib/route";

/**
 * 에이전트 화면들이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 불러 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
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

/** 조직의 환경 목록(환경 고르개가 처음 그리는 줄). 읽지 못하면 비어 있다 */
export const loadEnvironmentList = async (): Promise<ReadonlyArray<EnvironmentRow>> =>
{
    const sent = await readRoute(Schema.Array(EnvironmentRow), environmentsGet, paths.environmentsApi(), { params: {} });

    return sent.ok ? sent.value : [];
};

/** 배포의 컴퓨터(지금 환경 · 뜬 설정 · 맞는지). 읽지 못하면 `undefined` 다 */
export const loadComputerView = async (id: string): Promise<ComputerView | undefined> =>
{
    const sent = await readRoute(ComputerView, computerGet, paths.deploymentComputerApi(id), { params: { id } });

    return sent.ok ? sent.value : undefined;
};
