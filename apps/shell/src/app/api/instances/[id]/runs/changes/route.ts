import { instanceTopic } from "@os-playground/agents";

import { paths } from "@/lib/paths";

import { callerFor, changeStream } from "../../../../_lib/changeStream";
import { asPerson } from "../../../../_lib/kernel";
import { runsBody } from "../../../../_lib/runsDigest";
import { GET as runsGet } from "../route";

/**
 * 배포의 실행 기록이 바뀌었다는 신호(SSE, 2026-11-12). 지문은 실행 기록 창구(`GET /api/instances/[id]/runs`)의 답으로 짓는다.
 * 흐름의 규칙은 `_lib/changeStream.ts` 다. 일정 · 웹훅이 실행한 실행(`startRun` · `settleRun`)과 열린 세션의 상태가 그 배포의 토픽(`instance:<번호>`)으로 로그에 남는다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const call = callerFor(request);

    return changeStream(request, kernel, `runs:${id}`, [instanceTopic(id)], async () => (await runsBody(await call(runsGet, paths.instanceRunsApi(id), { id }))).digest);
});
