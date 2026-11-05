import { Option, Schema } from "effect";

import { callAppTool, SESSION_META, widgetGrant } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

/**
 * 화면이 부른 도구를 그 앱의 MCP 서버로 넘긴다(`tools/call` · `window.openai.callTool`). 모델을 지나지 않는다.
 *
 * ⚠ `sessionId` 를 주면 그 세션을 읽는 열쇠를 도구 호출의 `_meta["os-playground/session"]` 에 실어 보낸다. 앱 서버가 그것으로
 *    읽기 API 를 부른다.
 * ⚠ 답은 MCP 의 CallToolResult 그대로다. 호스트가 화면에 그대로 돌려준다.
 */
const Body = Schema.Struct({
    name: Schema.String,
    arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    sessionId: Schema.optionalKey(Schema.String),
});

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "도구 호출의 모양이 맞지 않아요." }, { status: 400 });
    }

    const grant = body.value.sessionId === undefined ? undefined : await widgetGrant(id, body.value.sessionId);
    const result = await callAppTool(id, body.value.name, body.value.arguments ?? {}, grant === undefined ? {} : { [SESSION_META]: grant });

    return result.ok ? Response.json(result.value) : failureResponse(result.reason);
}
