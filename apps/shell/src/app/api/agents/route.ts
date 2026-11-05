import { connection } from "next/server";
import { Option } from "effect";

import { decodeAgentConfig } from "@os-playground/agents";
import { createAgent, listAgents, listInstances } from "@os-playground/kernel";

import { asPerson } from "../_lib/kernel";

/**
 * 정의의 목록과 새 정의. 정의는 Managed Agents 의 에이전트처럼 버전이 쌓이는 설정이다(`packages/agents`).
 *
 * ⚠ 목록의 줄마다 그 정의로 고용한 인스턴스의 수를 함께 준다.
 */
export const GET = asPerson(async (_request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const [agents, instances] = await Promise.all([listAgents(kernel), listInstances(kernel)]);

    return Response.json(agents.map((agent) => ({ ...agent, instances: instances.filter((instance) => instance.agentId === agent.id).length })));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = decodeAgentConfig(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.name.trim() === "")
    {
        return Response.json({ error: "정의의 모양이 맞지 않아요. 이름과 모델은 꼭 있어야 해요." }, { status: 400 });
    }

    return Response.json(await createAgent({ ...body.value, name: body.value.name.trim() }, kernel), { status: 201 });
});
