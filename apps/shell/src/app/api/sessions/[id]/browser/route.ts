import { Option, Schema } from "effect";

import { browserAvailable, openSessionBrowser } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 세션의 자리에서 실행 중인 브라우저를 연다(13b). 스트림 주소와 보기 키(15분)를 돌려주고, `open` 을 주면 그 주소로 가고, `action` 을 주면 뒤로 · 앞으로 · 탭 일을 한다.
 *
 * ⚠ 볼 수 없는 세션은 없는 것(404)이다. 판정은 커널의 `openSessionBrowser` 가 세션과 같은 규칙으로 한다.
 * ⚠ 브라우저가 없는 컴퓨터는 200 의 `unavailable` 이다. 실패가 아니라 그 환경에서 할 수 없는 일이라, 사이드 패널이 이유를 그대로 보인다.
 * ⚠ 키는 이 답에만 담는다. 셸은 첫 메시지로 문지기에게 보내고 주소에 담지 않는다.
 */
const Action = Schema.Union([
    Schema.Struct({ kind: Schema.Literals(["back", "forward"]) }),
    Schema.Struct({ kind: Schema.Literal("tab-new"), url: Schema.optionalKey(Schema.String) }),
    Schema.Struct({ kind: Schema.Literals(["tab-select", "tab-close"]), tabId: Schema.String }),
]);

const Body = Schema.Struct({ open: Schema.optionalKey(Schema.String), action: Schema.optionalKey(Action) });

/** 이 컴퓨터에 브라우저가 있는지. 없으면 헤더의 「브라우저」 버튼을 세우지 않는다 */
export const GET = asPerson(async (_request, _context: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
    Response.json({ available: browserAvailable(kernel) }));

export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => ({})));

    if (Option.isNone(body))
    {
        return Response.json({ error: "요청의 형식이 맞지 않아요." }, { status: 400 });
    }

    const { open, action } = body.value;
    const opened = await openSessionBrowser(id, { ...(open === undefined ? {} : { navigate: open }), ...(action === undefined ? {} : { action }) }, kernel);

    switch (opened.kind)
    {
        case "missing":
            return Response.json({ error: "이 세션을 찾지 못했어요." }, { status: 404 });
        case "invalid":
            return Response.json({ error: opened.reason }, { status: 400 });
        case "failed":
            return Response.json({ error: opened.reason }, { status: 502 });
        case "unavailable":
        case "ready":
            return Response.json(opened, { headers: { "Cache-Control": "private, no-store" } });
    }
});
