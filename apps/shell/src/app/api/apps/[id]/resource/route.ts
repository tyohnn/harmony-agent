import { connection } from "next/server";

import { appResource, getApp, linkOpenerConfig, sessionVisible, widgetGrant, widgetSandbox, withSessionCredentials } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

import { asPerson } from "../../../_lib/kernel";

/**
 * 앱의 화면 틀(`ui://` 리소스)을 그 앱의 MCP 서버에서 읽어 돌려준다. 창의 호스트가 이 HTML 로 iframe 을 띄운다.
 *
 * ⚠ `?session=` 을 주면 그 세션을 읽는 열쇠(`grant`)를 함께 준다. 호스트가 화면에 도구 답의 `_meta["os-playground/session"]` 으로 넘긴다.
 *    화면 틀은 그 세션이 도는 환경의 「앱 자격 증명」을 따라 읽는다(13단계).
 * ⚠ 화면이 설 샌드박스 프록시의 주소(`sandbox`)를 서버가 짓는다. 이 요청을 보낸 창의 출처가 프록시의 부모가 된다(7b).
 * ⚠ `?drive=1` 이면 드라이브의 링크로 연 화면이다. 세션이 없고, 부른 사람의 연결만 싣는다(`linkOpenerConfig`, 2026-11-06).
 */
/**
 * 화면 틀을 읽은 창의 출처. 브라우저가 실은 Referer 의 출처를 먼저 쓰고, 없으면 요청 주소의 출처를 쓴다.
 *
 * ⚠ 프록시 뒤에서는 요청 주소의 호스트가 사람이 연 주소와 다를 수 있다. 다른 사이트가 이 주소를 불러도 답을 읽지 못하므로(CORS)
 *    Referer 를 믿어도 서명한 프록시 주소가 새지 않는다.
 */
const pageOrigin = (request: Request): string =>
{
    try
    {
        return new URL(request.headers.get("referer") ?? request.url).origin;
    }
    catch
    {
        return new URL(request.url).origin;
    }
};

export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const url = new URL(request.url);
    const session = url.searchParams.get("session");

    // ⚠ 볼 수 없는 세션의 번호면 그 세션의 자격 증명으로 리소스를 읽지 않는다(12b)
    if (session !== null && !await sessionVisible(session, kernel))
    {
        return failureResponse("forbidden");
    }

    const scoped = session !== null ? await withSessionCredentials(session, kernel) : url.searchParams.get("drive") === "1" ? linkOpenerConfig(kernel) : kernel;
    const [resource, grant] = await Promise.all([appResource(id, url.searchParams.get("uri") ?? "", scoped), session === null ? undefined : widgetGrant(id, session, kernel)]);

    return resource.ok
        ? Response.json({ ...resource.value, name: (await getApp(id, kernel))?.name ?? id, sandbox: widgetSandbox(id, resource.value.meta, pageOrigin(request)), ...(grant === undefined ? {} : { grant }) })
        : failureResponse(resource.reason);
});
