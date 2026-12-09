import { Option, Schema } from "effect";

import { connection } from "next/server";

import { appToolList, auditWidgetTool, callWidgetTool, getApp, linkOpenerConfig, type KernelConfig, type WidgetCall } from "@os-playground/kernel";

import { failureLine, failureResponse } from "@/lib/appFailure";

import { asPerson } from "../../../_lib/kernel";

/**
 * 화면이 호출한 도구를 그 앱의 MCP 서버로 넘긴다(`tools/call` · `window.openai.callTool`). 모델을 지나지 않는다.
 *
 * ⚠ `sessionId` 를 주면 그 세션을 읽는 키를 도구 호출의 `_meta["os-playground/session"]` 에 실어 보낸다. 앱 서버가 그것으로
 *    읽기 API 를 호출한다. `locale` · `userAgent` 는 `_meta["openai/locale"]` · `_meta["openai/userAgent"]` 로, `timeZone` 은 locale 의 나라와 함께
 *    `_meta["openai/userLocation"]` 으로 간다. 앱마다 다른 가명(`openai/subject` · `openai/organization` · `openai/session`)은 커널이 싣는다.
 * ⚠ `stream: true` 면 답을 NDJSON 으로 흘린다. 앱이 진행을 알리면 `{ type: "progress" }` 줄이, 끝나면 `{ type: "result" }` 나
 *    `{ type: "error" }` 줄이 선다. 창이 요청을 끊으면(`request.signal`) 앱 서버에 보낸 호출도 끊는다(7b).
 * ⚠ 답은 MCP 의 CallToolResult 그대로다. 호스트가 화면에 그대로 돌려준다.
 * ⚠ 부름마다 앱이 한 일(`widget.tool`)로 남긴다(9단계). 개발자 기록의 사용량이 모델이 호출한 도구와 함께 센다.
 * ⚠ `drive: true` 면 드라이브의 링크로 연 화면이 호출한 도구다. 세션 없이 호출한 사람의 연결만 싣는다(`linkOpenerConfig`, 2026-11-06).
 */
/**
 * 앱 서버의 도구 이름 모두(2026-11-17, 앱 상세의 연결된 커넥터 줄 「도구」). 조직의 설정으로 `tools/list` 를 모두 읽고, 스토어의 목록이 보류한 도구는 뺀다.
 * 설치하지 않은 앱은 404, 서버에 닿지 않거나 인증에서 막히면 그 이유의 답이다.
 */
export const GET = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const app = await getApp((await params).id, kernel);

    if (app === undefined)
    {
        return Response.json({ error: "설치한 앱이 아니에요." }, { status: 404 });
    }

    const listed = await appToolList(app, kernel);

    return listed.ok ? Response.json({ names: listed.value.map((tool) => tool.name) }) : failureResponse(listed.reason);
});

const Body = Schema.Struct({
    name: Schema.String,
    arguments: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    sessionId: Schema.optionalKey(Schema.String),
    drive: Schema.optionalKey(Schema.Boolean),
    locale: Schema.optionalKey(Schema.String),
    userAgent: Schema.optionalKey(Schema.String),
    timeZone: Schema.optionalKey(Schema.String),
    stream: Schema.optionalKey(Schema.Boolean),
});

const callOf = (body: typeof Body.Type, signal: AbortSignal): WidgetCall => ({
    signal,
    ...(body.sessionId === undefined ? {} : { sessionId: body.sessionId }),
    ...(body.locale === undefined ? {} : { locale: body.locale.slice(0, 35) }),
    ...(body.userAgent === undefined ? {} : { userAgent: body.userAgent.slice(0, 200) }),
    ...(body.timeZone === undefined ? {} : { timeZone: body.timeZone.slice(0, 64) }),
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "도구 호출의 형식이 맞지 않아요." }, { status: 400 });
    }

    const given = body.value;
    const scoped: KernelConfig = given.sessionId === undefined && given.drive === true ? linkOpenerConfig(kernel) : kernel;

    if (given.stream !== true)
    {
        const result = await callWidgetTool(id, given.name, given.arguments ?? {}, callOf(given, request.signal), scoped);

        await auditWidgetTool(id, given.sessionId, given.name, result, kernel);

        return result.ok ? Response.json(result.value) : failureResponse(result.reason);
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        start: async (controller) =>
        {
            // ⚠ 창이 끊은 뒤에는 쓸 곳이 없다. 닫힌 흐름에 쓰면 던지므로 삼킨다
            const write = (line: unknown): void =>
            {
                try
                {
                    controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
                }
                catch
                {
                    return;
                }
            };
            const result = await callWidgetTool(id, given.name, given.arguments ?? {}, { ...callOf(given, request.signal), onProgress: (progress) => write({ type: "progress", ...progress }) }, scoped);

            await auditWidgetTool(id, given.sessionId, given.name, result, kernel);
            write(result.ok ? { type: "result", result: result.value } : failureLine(result.reason));

            try
            {
                controller.close();
            }
            catch
            {
                return;
            }
        },
    });

    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
});
