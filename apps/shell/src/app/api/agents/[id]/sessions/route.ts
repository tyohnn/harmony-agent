import { connection } from "next/server";

import { getAgent, listAgentInstances, listSessions } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 에이전트 정의 하나로 연 세션들. 그 에이전트 정의로 고용한 인스턴스마다의 세션을 모아 최근 것부터 준다(상세의 「세션」 탭).
 *
 * ⚠ 표를 직접 읽지 않는다. 테넌트로 좁히는 일은 커널의 DB 질의가 한다(RLS 는 모두 거절).
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;

    const [agent, instances] = await Promise.all([getAgent(id, kernel), listAgentInstances(kernel, id)]);

    if (agent === undefined)
    {
        return Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 });
    }

    const sessions = await Promise.all(instances.map(async (instance) => (await listSessions(kernel, { instanceId: instance.id })).map((session) => ({ ...session, instanceName: instance.name }))));

    return Response.json(sessions.flat().sort((left, right) => right.updatedAt.localeCompare(left.updatedAt)));
});
