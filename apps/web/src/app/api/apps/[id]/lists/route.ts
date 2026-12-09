import { connection } from "next/server";

import { linkOpenerConfig, widgetList, type WidgetList } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

import { asPerson } from "../../../_lib/kernel";

/**
 * 화면이 묻는 앱 서버의 목록(`tools/list` · `resources/list` · `resources/templates/list`). `?kind=tools|resources|templates`.
 *
 * ⚠ 도구는 화면이 호출할 수 있는 것(`visibility` 에 `app`)만 돌려준다. 여러 쪽은 커널이 모두 읽어 한 번에 준다(7b).
 * ⚠ `?session=` 을 주면 그 세션이 실행되는 환경의 「앱 자격 증명」을 따른다(13단계). 빠진 지켜지는 앱은 연결부터 하라는 답이다.
 * ⚠ `?drive=1` 이면 드라이브의 링크로 연 화면이다. 호출한 사람의 연결만 싣는다(`linkOpenerConfig`, 2026-11-06).
 */
const KINDS: ReadonlyArray<WidgetList> = ["tools", "resources", "templates"];

export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const asked = new URL(request.url).searchParams.get("kind");
    const kind = KINDS.find((known) => known === asked);

    if (kind === undefined)
    {
        return Response.json({ error: "목록의 종류가 맞지 않아요." }, { status: 400 });
    }

    const query = new URL(request.url).searchParams;
    const session = query.get("session");
    const result = await widgetList(id, kind, query.get("drive") === "1" ? linkOpenerConfig(kernel) : kernel, session ?? undefined);

    return result.ok ? Response.json(result.value) : failureResponse(result.reason);
});
