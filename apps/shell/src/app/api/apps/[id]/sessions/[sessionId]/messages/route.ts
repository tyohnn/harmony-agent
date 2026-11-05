import { connection } from "next/server";

import { appMessages } from "@os-playground/kernel";

import { appKernel, callerOf, type SessionParams } from "../../../../../_lib/appApi";

/**
 * 읽기 API. 앱이 세션의 대화를 장부에서 읽는다. 머리 `Authorization: Bearer <토큰>` 의 토큰은 그 앱 · 그 세션의 것이어야 한다.
 *
 * ⚠ 범위는 앱의 권한이 정한다. `conversation.read` 가 없으면 그 앱의 도구 호출과 답만, 있으면 그 앱의 도구가 불린 차례의 말과
 *    답까지 돌려준다(`@os-playground/apps` 의 `conversationFor`).
 * ⚠ 이 주소는 커널의 `messagesUrl` 이 만들어 웹훅과 도구 호출에 싣는다. 라우트를 옮기면 그 함수도 고친다.
 */
export async function GET(request: Request, context: SessionParams): Promise<Response>
{
    await connection();

    const caller = await callerOf(request, context);
    const { appId: id, sessionId } = caller;
    const kernel = appKernel(caller);
    const read = kernel === undefined ? { ok: false as const, status: 401 as const } : await appMessages(id, sessionId, caller.token, kernel);

    if (!read.ok)
    {
        return Response.json({ error: read.status === 401 ? "이 세션을 읽을 열쇠가 아니에요." : "세션이나 앱이 없어요." }, { status: read.status });
    }

    return Response.json({ app_id: id, session_id: sessionId, ...read.conversation });
}
