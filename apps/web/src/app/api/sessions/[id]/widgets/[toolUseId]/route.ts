import { Option, Schema } from "effect";

import { widgetAction, type WidgetAction } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 화면이 세션에 하는 일. 창의 호스트가 화면의 요청을 받아 넘긴다.
 *
 * | `action` | 화면의 요청 |
 * |---|---|
 * | `message` | `ui/message` · `window.openai.sendFollowUpMessage` |
 * | `context` | `ui/update-model-context` |
 * | `state` | `window.openai.setWidgetState` |
 *
 * ⚠ 셋 다 권한을 묻지 않는다. Claude 와 ChatGPT 가 모든 화면에 허용하는 일이다.
 * ⚠ 어느 앱의 화면인지는 DB 의 `app.widget` 이벤트가 정한다. 몸에 앱 번호를 받지 않는다.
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

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string; toolUseId: string }> }, kernel): Promise<Response> =>
{
    const { id, toolUseId } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || (body.value.action === "message" && body.value.text.trim() === ""))
    {
        return Response.json({ error: "화면이 보낸 것의 형식이 맞지 않아요." }, { status: 400 });
    }

    const result = await widgetAction(id, toolUseId, actionOf(body.value), kernel);

    switch (result)
    {
        case "sent":
        case "queued":
            return Response.json({ result }, { status: 202 });
        case "saved":
            return new Response(null, { status: 204 });
        case "missing":
            return Response.json({ error: "세션이나 화면이 없어요." }, { status: 404 });
        case "too-large":
            return Response.json({ error: "화면 상태가 너무 커요." }, { status: 413 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 메시지를 보낼 수 있어요.", reason: "view-only" }, { status: 403 });
    }
});
