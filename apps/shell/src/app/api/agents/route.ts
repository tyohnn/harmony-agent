import { connection } from "next/server";
import { Option } from "effect";

import { decodeAgentConfig, definitionChange, partsIssue } from "@os-playground/agents";
import { createAgent, listAgents, listAgentInstances } from "@os-playground/kernel";

import { partsIssueText } from "@/lib/definitionParts";
import { MANAGED_MARK } from "@/lib/deployments";

import { asPerson } from "../_lib/kernel";

/**
 * 에이전트 정의의 목록과 새 에이전트 정의. 에이전트 정의는 Managed Agents 의 에이전트처럼 버전이 쌓이는 설정이다(`packages/agents`).
 *
 * ⚠ 목록의 줄마다 그 에이전트 정의로 고용한 인스턴스의 수를 함께 준다.
 * ⚠ 관리 표시(`metadata` 의 `os.managed`)를 붙인 에이전트 정의는 만들지 않는다(400). 그 표시는 운영의 하모니만 단다(2026-11-08).
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [agents, instances] = await Promise.all([listAgents(kernel), listAgentInstances(kernel)]);

    return Response.json(agents.map((agent) => ({ ...agent, instances: instances.filter((instance) => instance.agentId === agent.id).length })));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = decodeAgentConfig(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "에이전트 정의의 형식이 맞지 않아요. 이름과 모델은 꼭 있어야 해요." }, { status: 400 });
    }

    const issue = partsIssue(body.value);

    if (issue !== undefined)
    {
        return Response.json({ error: partsIssueText(issue) }, { status: 400 });
    }

    if (definitionChange(undefined, body.value) === "forged")
    {
        return Response.json({ error: MANAGED_MARK }, { status: 400 });
    }

    return Response.json(await createAgent({ ...body.value, name: body.value.name.trim() }, kernel), { status: 201 });
});
