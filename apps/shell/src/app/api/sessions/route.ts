import { connection } from "next/server";

import { listSessions, startInstanceSession, startSession } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../_lib/kernel";

/**
 * 세션 목록과 새 세션. 첫 말을 받아 커널에 넘기고 세션 번호를 돌려준다. 사건은 `events` 창구로 흘러나온다.
 *
 * ⚠ 로그인이 없다. 0~3단계의 창은 한 사람이 자기 컴퓨터에서 띄우는 서버다(`apps/shell/CLAUDE.md`).
 * ⚠ 목록은 요청마다 장부를 읽는다. `connection()` 이 없으면 빌드가 목록을 한 번 구워 두고 그것만 돌려준다.
 * ⚠ `?project=<번호>` 를 주면 그 프로젝트의 스레드만, `?archived=1` 이면 보관한 세션만 돌려준다.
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
        return Response.json({ error: "보낼 말을 적어 주세요." }, { status: 400 });
    }

    const scope = body.projectId === undefined ? {} : { projectId: body.projectId };

    if (body.instanceId === undefined)
    {
        return Response.json(await startSession(toOutgoing(body), kernel, scope), { status: 201 });
    }

    const started = await startInstanceSession(body.instanceId, toOutgoing(body), kernel, scope);

    return started === undefined ? Response.json({ error: "그 인스턴스가 없어요." }, { status: 404 }) : Response.json(started, { status: 201 });
});
