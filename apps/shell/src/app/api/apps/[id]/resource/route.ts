import { connection } from "next/server";

import { appResource, getApp, widgetGrant } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

/**
 * 앱의 화면 틀(`ui://` 리소스)을 그 앱의 MCP 서버에서 읽어 돌려준다. 창의 호스트가 이 HTML 로 iframe 을 띄운다.
 *
 * ⚠ `?session=` 을 주면 그 세션을 읽는 열쇠(`grant`)를 함께 준다. 호스트가 화면에 도구 답의 `_meta["os-playground/session"]` 으로 넘긴다.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response>
{
    await connection();

    const { id } = await params;
    const url = new URL(request.url);
    const session = url.searchParams.get("session");
    const [resource, grant] = await Promise.all([appResource(id, url.searchParams.get("uri") ?? ""), session === null ? undefined : widgetGrant(id, session)]);

    return resource.ok
        ? Response.json({ ...resource.value, name: getApp(id)?.name ?? id, ...(grant === undefined ? {} : { grant }) })
        : failureResponse(resource.reason);
}
