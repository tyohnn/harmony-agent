import { connection } from "next/server";

import { appResource, getApp, linkOpenerConfig, sessionAppConfig, widgetGrant, widgetSandbox } from "@os-playground/kernel";

import { failureResponse } from "@/lib/appFailure";

import { pageOrigin } from "../../../_lib/pageOrigin";
import { asPerson } from "../../../_lib/kernel";

/**
 * 앱의 화면 프레임(`ui://` 리소스)을 그 앱의 MCP 서버에서 읽어 돌려준다. 창의 호스트가 이 HTML 로 iframe 을 띄운다.
 *
 * ⚠ `?session=` 을 주면 그 세션을 읽는 키(`grant`)를 함께 준다. 호스트가 화면에 도구 답의 `_meta["os-playground/session"]` 으로 넘긴다.
 *    화면 프레임은 그 세션이 실행되는 환경의 「앱 자격 증명」을 따라 읽는다(13단계). 그 세션의 실행 주체가 아니면 403 `view-only` 다(2026-11-18).
 * ⚠ 화면이 설 샌드박스 프록시의 주소(`sandbox`)를 서버가 짓는다. 이 요청을 보낸 창의 출처가 프록시의 부모가 된다(7b).
 * ⚠ `?drive=1` 이면 드라이브의 링크로 연 화면이다. 세션이 없고, 호출한 사람의 연결만 싣는다(`linkOpenerConfig`, 2026-11-06).
 */
export const GET = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { id } = await params;
    const url = new URL(request.url);
    const session = url.searchParams.get("session");

    // ⚠ 볼 수 없는 세션의 번호면 그 세션의 자격 증명으로 리소스를 읽지 않는다(12b). 보기만 하는 세션(실행 주체가 아니다)도 그 사람의 연결로 읽지 않는다(2026-11-18)
    const verdict = session === null ? undefined : await sessionAppConfig(session, kernel);

    if (verdict !== undefined && !verdict.ok)
    {
        return failureResponse(verdict.reason);
    }

    const scoped = verdict !== undefined ? verdict.config : url.searchParams.get("drive") === "1" ? linkOpenerConfig(kernel) : kernel;
    const [resource, grant] = await Promise.all([appResource(id, url.searchParams.get("uri") ?? "", scoped), session === null ? undefined : widgetGrant(id, session, kernel)]);

    return resource.ok
        ? Response.json({ ...resource.value, name: (await getApp(id, kernel))?.name ?? id, sandbox: widgetSandbox(id, resource.value.meta, pageOrigin(request)), ...(grant === undefined ? {} : { grant }) })
        : failureResponse(resource.reason);
});
