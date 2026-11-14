import { finishConnectorConnect, rescanConnector } from "@os-playground/kernel";

import { asPerson } from "../../../../../_lib/kernel";

/**
 * 커넥터 연결의 OAuth 콜백(B2). 인가 서버가 개발자의 브라우저를 `code` · `state` · `iss` 와 함께 이리로 보낸다. 커널이 커넥터 주인인지 다시 보고
 * state → iss → error 차례로 확인한 뒤 코드를 토큰으로 바꿔 봉인하고, 「연결하기」를 누른 화면으로 돌려보낸다.
 *
 * 맺었으면 곧바로 다시 스캔해 돌아간 화면의 도구 표가 찬다.
 *
 * ⚠ 실패해도 화면으로 돌려보내고 `connector-connect=<이유>` 만 붙인다. 인가 서버가 보낸 `error_description` 은 싣지 않는다(창의 앱 콜백과 같다).
 * ⚠ 이 주소는 개발자가 제 인가 서버에 적는 콜백이다. 커널의 `connectorCallbackUrl` 과 같아야 한다.
 */
type Params = { params: Promise<{ id: string }> };

const param = (url: URL, name: string): Record<string, string> =>
{
    const value = url.searchParams.get(name);

    return value === null ? {} : { [name]: value };
};

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const url = new URL(request.url);
    const finished = await finishConnectorConnect((await params).id, { ...param(url, "code"), ...param(url, "state"), ...param(url, "iss"), ...param(url, "error") }, kernel);
    const target = new URL(finished.returnTo, url.origin);

    if (finished.ok)
    {
        await rescanConnector((await params).id, kernel);
    }

    target.searchParams.set("connector-connect", finished.ok ? "connected" : finished.reason);

    return new Response(null, { status: 303, headers: { location: `${target.pathname}${target.search}` } });
});
