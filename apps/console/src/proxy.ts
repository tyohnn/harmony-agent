import { NextResponse, type NextRequest } from "next/server";

import { hasSessionCookie } from "@os-playground/kernel/auth/cookies";

/**
 * 화면 주소의 낙관적 관문. 세션 쿠키가 하나도 없으면 로그인으로 보낸다(`?next=` 에 돌아올 곳).
 *
 * ⚠ 쿠키가 있는지만 본다. 서명 · 소속은 콘솔의 관문(`(console)/_components/Gate.tsx`)과 창구마다의 관문이 다시 본다.
 * ⚠ 창구(`/api/**`) · 로그인 · `/no-access` · 정적 파일은 지나지 않는다.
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
    matcher: ["/((?!api/|_next/|login|no-access|favicon\\.ico).*)"],
};
