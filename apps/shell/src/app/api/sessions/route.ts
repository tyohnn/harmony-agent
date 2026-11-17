import { connection } from "next/server";

import { listSessions, sendToDm, startInstanceSession } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../_lib/kernel";

/**
 * 세션 목록과 새 세션. 첫 메시지를 받아 커널에 넘기고 세션 번호를 돌려준다. 이벤트는 `events` 창구로 흘러나온다.
 *
 * ⚠ 로그인이 없다. 0~3단계의 셸은 한 사람이 자기 컴퓨터에서 실행하는 서버다(`apps/shell/CLAUDE.md`).
 * ⚠ 목록은 요청마다 DB 를 읽는다. `connection()` 이 없으면 빌드가 목록을 한 번 구워 두고 그것만 돌려준다.
 * ⚠ `?project=<번호>` 를 주면 그 프로젝트의 스레드만, `?archived=1` 이면 보관한 세션만 돌려준다.
 * ⚠ **배포 없이 여는 세션은 없다**(2026-11-08). `instanceId` 가 없으면 400 이다. 「새로 만들기」는 하모니에게 보낸다.
 * ⚠ **배포에게 프로젝트 밖에서 말하면 그 배포와의 DM 이다**(2026-11-08). DM 은 (배포, 사람)마다 하나라, 이미 있으면 새로 열지 않고 그 세션에 잇는다(`sendToDm`).
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    await connection();

    const url = new URL(request.url);
    const project = url.searchParams.get("project");
    return Response.json(await listSessions(kernel, { archived: url.searchParams.get("archived") === "1", ...(project === null ? {} : { projectId: project }) }));
});

export const POST = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const body = await readMessage(request);

    if (body === undefined)
    {
        return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }

    if (body.instanceId === undefined)
    {
        return Response.json({ error: "보낼 에이전트를 선택해 주세요." }, { status: 400 });
    }

    const scope = body.projectId === undefined ? {} : { projectId: body.projectId };

    const started = body.projectId === undefined ? await sendToDm(body.instanceId, toOutgoing(body), kernel) : await startInstanceSession(body.instanceId, toOutgoing(body), kernel, scope);

    return started === undefined || started === "missing" ? Response.json({ error: "그 배포가 없어요." }, { status: 404 }) : Response.json(started, { status: 201 });
});
