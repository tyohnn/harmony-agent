import { connection } from "next/server";

import { listSessions, startSession } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

/**
 * 세션 목록과 새 세션. 첫 말을 받아 커널에 넘기고 세션 번호를 돌려준다. 사건은 `events` 창구로 흘러나온다.
 *
 * ⚠ 로그인이 없다. 0~3단계의 창은 한 사람이 자기 컴퓨터에서 띄우는 서버다(`apps/shell/CLAUDE.md`).
 * ⚠ 목록은 요청마다 세션 기록을 읽는다. `connection()` 이 없으면 빌드가 목록을 한 번 구워 두고 그것만 돌려준다.
 * ⚠ `?project=<번호>` 를 주면 그 프로젝트의 스레드만, `?archived=1` 이면 보관한 세션만 돌려준다.
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    const url = new URL(request.url);
    const project = url.searchParams.get("project");
    const sessions = listSessions(undefined, { archived: url.searchParams.get("archived") === "1" });

    return Response.json(project === null ? sessions : sessions.filter((session) => session.projectId === project));
}

export async function POST(request: Request): Promise<Response>
{
    const body = await readMessage(request);

    if (body === undefined)
    {
        return Response.json({ error: "보낼 말을 적어 주세요." }, { status: 400 });
    }

    return Response.json(startSession(toOutgoing(body), undefined, body.projectId === undefined ? {} : { projectId: body.projectId }), { status: 201 });
}
