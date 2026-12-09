import { NextResponse, type NextRequest } from "next/server";

import { hasSessionCookie } from "@os-playground/kernel/auth/cookies";

/**
 * 화면 주소의 낙관적 관문. 세션 쿠키가 하나도 없으면 로그인으로 보낸다(`?next=` 에 돌아올 곳).
 *
 * ⚠ 쿠키가 있는지만 본다. 서명 · 소속은 콘솔의 관문(`(console)/_components/Gate.tsx`)과 창구마다의 관문이 다시 본다.
 * ⚠ 창구(`/api/**`) · 로그인 · `/no-access` · 정적 파일은 지나지 않는다.
 * ⚠ **matcher 의 지나지 않는 항목은 경계까지 적는다.** 화면은 `이름(?:/|$|\.rsc$|\.segments/.+\.segment\.rsc$)` 로 그 아래 주소까지,
 *    파일은 `이름$` 으로 그 하나만 뺀다. 맨 이름(`login`)만 적으면 `/login-history` 같은 다른 주소도 로그인 없이 열린다. Next 는 이 값을
 *    빌드에서 그대로 읽으므로 상수로 묶지 못한다. 항목을 더하면 `proxy.test.ts` 의 표에도 그 주소와 비슷한 이름을 더한다.
 * ⚠ 화면의 경계에 든 `.rsc` · `.segments/….segment.rsc` 는 Next 가 matcher 뒤에 붙여 같은 화면으로 보는 전송 꼴이라, 빼면 그 꼴만 관문에
 *    걸린다. Next 가 함께 붙이는 `_next/data/<빌드>/….json` 은 pages 라우터의 꼴이고 콘솔은 app 라우터뿐이라 오지 않으므로 넣지 않는다.
 */
export function proxy(request: NextRequest): NextResponse
{
    if (hasSessionCookie(request.cookies.getAll().map((cookie) => cookie.name)))
    {
        return NextResponse.next();
    }

    const login = new URL("/login", request.url);

    login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);

    return NextResponse.redirect(login);
}

export const config = {
    matcher: ["/((?!api/|_next/|login(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|no-access(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|favicon\\.ico$).*)"],
};
