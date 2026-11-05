import { Option, Schema } from "effect";

import { widgetAction, type WidgetAction } from "@os-playground/kernel";

/**
 * 화면이 세션에 하는 일. 창의 호스트가 화면의 요청을 받아 넘긴다.
 *
 * | `action` | 화면의 요청 | 권한 |
 * |---|---|---|
 * | `message` | `ui/message` · `window.openai.sendFollowUpMessage` | `message.send` |
 * | `context` | `ui/update-model-context` | `context.add` |
 * | `state` | `window.openai.setWidgetState` | 묻지 않는다 |
 *
 * ⚠ 어느 앱의 화면인지는 장부의 `app.widget` 사건이 정한다. 몸에 앱 번호를 받지 않는다.
 */
const Body = Schema.Union([
    Schema.Struct({ action: Schema.Literal("message"), text: Schema.String }),
    Schema.Struct({ action: Schema.Literal("context"), text: Schema.String }),
    Schema.Struct({ action: Schema.Literal("state"), state: Schema.Unknown }),
]);

const actionOf = (body: typeof Body.Type): WidgetAction =>
{
    switch (body.action)
    {
        case "message":
            return { kind: "message", text: body.text };
        case "context":
            return { kind: "context", text: body.text };
        case "state":
            return { kind: "state", state: body.state };
    }
};

export async function POST(request: Request, { params }: { params: Promise<{ id: string; toolUseId: string }> }): Promise<Response>
{
    const { id, toolUseId } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || (body.value.action === "message" && body.value.text.trim() === ""))
    {
        return Response.json({ error: "화면이 보낸 것의 모양이 맞지 않아요." }, { status: 400 });
    }

    const result = await widgetAction(id, toolUseId, actionOf(body.value));

    switch (result)
    {
        case "sent":
        case "queued":
            return Response.json({ result }, { status: 202 });
        case "saved":
            return new Response(null, { status: 204 });
        case "missing":
            return Response.json({ error: "세션이나 화면이 없어요." }, { status: 404 });
        case "forbidden":
            return Response.json({ error: "이 앱에는 그 일을 할 권한이 없어요." }, { status: 403 });
        case "too-large":
            return Response.json({ error: "화면 상태가 너무 커요." }, { status: 413 });
    }
}
