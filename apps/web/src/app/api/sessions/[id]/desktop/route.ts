import { desktopAvailable, openSessionDesktop } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 세션의 자리에 뜬 데스크톱 화면을 연다(2026-11-23). VNC 의 문지기 주소 · 보기 키(15분) · 누를 수 있는지를 돌려준다.
 *
 * ⚠ 볼 수 없는 세션은 없는 것(404)이다. 판정은 커널의 `openSessionDesktop` 이 세션과 같은 규칙으로 한다.
 * ⚠ 누를 수 있는지(`control`)는 그 세션의 실행 주체인지로 커널이 정하고, 문지기가 그 값으로 입력을 거른다. 창의 값은 보이기만 한다.
 * ⚠ 데스크톱이 없는 컴퓨터 · 아직 데스크톱이 깔리지 않은 자리는 200 의 `unavailable` 이다. 사이드 패널이 이유를 그대로 보인다.
 * ⚠ 키는 이 답에만 싣는다. 창은 첫 메시지로 문지기에게 보내고 주소에 싣지 않는다.
 */
export const GET = asPerson(async (_request, _context: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
    Response.json({ available: desktopAvailable(kernel) }));

export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const { id } = await params;
    const opened = await openSessionDesktop(id, kernel);

    switch (opened.kind)
    {
        case "missing":
            return Response.json({ error: "이 세션을 찾지 못했어요." }, { status: 404 });
        case "failed":
            return Response.json({ error: opened.reason }, { status: 502 });
        case "unavailable":
        case "ready":
            return Response.json(opened, { headers: { "Cache-Control": "private, no-store" } });
    }
});
