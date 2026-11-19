import { connection } from "next/server";

import { deploymentRuns, getAgentInstance, listSessions } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 배포된 에이전트의 실행 기록에 세션의 쪽을 더한 것(배포된 에이전트 상세의 「실행 기록」 표). 최근 것이 앞이다.
 *
 * ⚠ 실행마다 연 세션이 고정한 에이전트 버전(`agentVersion`)과 세션의 지금 상태(`sessionStatus`)를 더한다. 세션을 열지 못한 실행이나
 *    보관한 세션의 줄에는 없다. 버전은 세션이 없을 때 배포된 에이전트가 고정한 버전으로 대신한다.
 * ⚠ 날것의 실행 기록(`/api/deployments/[id]/runs`)은 그대로 둔다. 거기를 읽는 옛 화면과 기록이 같은 모양을 지킨다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const deployment = await getAgentInstance(id, kernel);

    if (deployment === undefined)
    {
        return Response.json({ error: "배포된 에이전트가 없어요." }, { status: 404 });
    }

    const [runs, sessions] = await Promise.all([deploymentRuns(id, kernel, 100), listSessions(kernel, { instanceId: id })]);
    const byId = new Map(sessions.map((session) => [session.id, session]));

    return Response.json(runs.map((run) =>
    {
        const session = run.sessionId === undefined ? undefined : byId.get(run.sessionId);
        const version = session?.agentVersion ?? deployment.agentVersion;

        return { ...run, tenantId: undefined, agentVersion: version, sessionStatus: session?.status };
    }));
});
