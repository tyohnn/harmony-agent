import { connection } from "next/server";

import { isManaged } from "@os-playground/agents";
import { agentVersions, getAgent, getAgentInstance } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 배포된 에이전트 하나(배포된 에이전트 상세 화면이 읽는다). 배포된 에이전트의 줄과, 그 배포된 에이전트가 가리키는 에이전트의 이름 · 지금 버전 · 만들어 둔 버전들.
 *
 * ⚠ 볼 수 없는 배포된 에이전트(다른 조직의 것)는 404 다. 에이전트가 사라진 배포된 에이전트는 없다(고용할 때 에이전트가 서 있다).
 * ⚠ 하모니의 내부 줄(agent_instance)이면 `managed: true` 를 싣는다. 화면은 배포된 에이전트 상세 대신 「운영이 관리하는 에이전트」를 세운다(2026-11-19).
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const deployment = await getAgentInstance(id, kernel);
    const agent = deployment === undefined ? undefined : await getAgent(deployment.agentId, kernel);

    if (deployment === undefined || agent === undefined)
    {
        return Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 });
    }

    const versions = await agentVersions(agent.id, kernel);

    return Response.json({
        deployment: { ...deployment, tenantId: undefined },
        agent: { id: agent.id, name: agent.config.name, version: agent.version, archived: agent.archived === true, versions: versions.map((item) => item.version) },
        ...(isManaged(agent.config) ? { managed: true } : {}),
    });
});
