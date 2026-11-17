import { finishAppConnect } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 앱의 OAuth 콜백(7b-2). 인가 서버가 사람의 브라우저를 `code` · `state` · `iss` 와 함께 이리로 보낸다. 커널이 state → iss → error 차례로
 * 확인하고 코드를 토큰으로 바꿔 금고에 둔 뒤, 연결하기를 누른 화면으로 돌려보낸다.
 *
 * ⚠ 실패해도 화면으로 돌려보내고 `app-connect=<앱>:<이유>` 만 붙인다. 인가 서버가 보낸 `error_description` 은 담지 않는다.
 *    iss 가 어긋난 응답의 문구는 다른 인가 서버가 지어낸 것일 수 있다(명세 「Authorization Response Validation」).
 */
type Params = { params: Promise<{ id: string }> };

const param = (url: URL, name: string): Record<string, string> =>
{
    const value = url.searchParams.get(name);

    return value === null ? {} : { [name]: value };
};

export const GET = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const { id } = await params;
    const url = new URL(request.url);
    const finished = await finishAppConnect(id, { ...param(url, "code"), ...param(url, "state"), ...param(url, "iss"), ...param(url, "error") }, kernel);
    const target = new URL(finished.returnTo, url.origin);

    target.searchParams.set("app-connect", finished.ok ? `${id}:connected` : `${id}:${finished.reason}`);

    return new Response(null, { status: 303, headers: { location: `${target.pathname}${target.search}` } });
});
