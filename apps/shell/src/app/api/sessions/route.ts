import { connection } from "next/server";

import { getProject, listSessions, startInstanceSession } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../_lib/kernel";

/**
 * 세션 목록과 새 세션. 첫 메시지를 받아 커널에 넘기고 세션 번호를 돌려준다. 이벤트는 `events` 창구로 흘러나온다.
 *
 * ⚠ 로그인이 없다. 0~3단계의 창은 한 사람이 자기 컴퓨터에서 띄우는 서버다(`apps/shell/CLAUDE.md`).
 * ⚠ 목록은 요청마다 DB 를 읽는다. `connection()` 이 없으면 빌드가 목록을 한 번 구워 두고 그것만 돌려준다.
 * ⚠ `?project=<번호>` 를 주면 그 프로젝트의 스레드만, `?archived=1` 이면 보관한 세션만 돌려준다.
 * ⚠ **고용한 에이전트 없이 여는 세션은 없다**(2026-11-08). `instanceId` 가 없으면 400 이다. 「새로 만들기」는 하모니에게 보낸다.
 * ⚠ **세션은 프로젝트 안에서만 연다**(2026-11-17). DM 은 걷었다. `projectId` 가 없으면 400 이고, 하모니와의 대화도 프로젝트의 코디네이터 세션이다.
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

    if (body.projectId === undefined)
    {
        return Response.json({ error: "세션은 프로젝트 안에서 열어요. 프로젝트를 선택해 주세요." }, { status: 400 });
    }

    // ⚠ 볼 수 없는 프로젝트(남의 프로젝트)는 없는 프로젝트다
    if (await getProject(body.projectId, kernel) === undefined)
    {
        return Response.json({ error: "프로젝트가 없어요." }, { status: 404 });
    }

    const started = await startInstanceSession(body.instanceId, toOutgoing(body), kernel, { projectId: body.projectId });

    return started === undefined ? Response.json({ error: "그 고용한 에이전트가 없어요." }, { status: 404 }) : Response.json(started, { status: 201 });
});
