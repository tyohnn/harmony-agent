import { paths } from "@/lib/paths";

import { callerFor, changeStream } from "../../../../_lib/changeStream";
import { asPerson } from "../../../../_lib/kernel";
import { runsBody } from "../../../../_lib/runsDigest";
import { GET as runsGet } from "../route";

/**
 * 배포된 에이전트의 실행 기록이 바뀌었다는 신호(SSE, 2026-11-12). 지문은 실행 기록 창구(`GET /api/instances/[id]/runs`)의 답으로 짓는다.
 * 흐름의 규칙은 `_lib/changeStream.ts` 다. 스케줄러 · 웹훅이 실행한 실행(`startRun` · `settleRun`)과 열린 세션의 상태가 알림을 낸다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const call = callerFor(request);

    return changeStream(request, kernel.tenantId, `runs:${id}`, async () => (await runsBody(await call(runsGet, paths.instanceRunsApi(id), { id }))).digest);
});
