import { openThread, widgetThreads } from "@os-playground/kernel";

import { bodyOf, commentResponse } from "../../../_lib/comments";
import { asPerson } from "../../../_lib/kernel";

/**
 * 세션 안의 앱 화면에 단 댓글(2026-11-09, 2a). `GET` 은 그 세션(`?widget=<도구 호출 번호>` 면 그 화면)의 스레드를 새 것부터, `?resolved=1` 이면 해결한 것도
 * 싣는다. `POST { toolUseId, anchor, body }` 는 그 화면의 한 자리에 스레드를 연다.
 *
 * ⚠ 볼 수 없는 세션은 404 다. 어느 앱의 화면인지는 DB 의 `app.widget` 이벤트가 정하고, 몸에 앱 번호를 받지 않는다.
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const query = new URL(request.url).searchParams;
    const widget = query.get("widget");
    const threads = await widgetThreads(id, { scope: widget === null || widget === "" ? { kind: "session" } : { kind: "widget", toolUseId: widget }, showResolved: query.get("resolved") === "1" }, kernel);

    return threads === undefined ? Response.json({ error: "이 세션의 댓글을 볼 수 없어요." }, { status: 404 }) : Response.json({ threads });
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = await bodyOf(request);

    if (typeof body.toolUseId !== "string" || body.toolUseId === "")
    {
        return Response.json({ error: "댓글을 달 화면을 알 수 없어요." }, { status: 400 });
    }

    return commentResponse(await openThread(id, body.toolUseId, { anchor: body.anchor, body: body.body }, kernel), 201);
});
