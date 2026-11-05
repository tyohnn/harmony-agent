import { connection } from "next/server";

import { widgetList, type WidgetList } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

import { asPerson } from "../../../_lib/kernel";

/**
 * 화면이 묻는 앱 서버의 목록(`tools/list` · `resources/list` · `resources/templates/list`). `?kind=tools|resources|templates`.
 *
 * ⚠ 도구는 화면이 부를 수 있는 것(`visibility` 에 `app`)만 돌려준다. 여러 쪽은 커널이 모두 읽어 한 번에 준다(7b).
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

    const result = await widgetList(id, kind, kernel);

    return result.ok ? Response.json(result.value) : failureResponse(result.reason);
});
