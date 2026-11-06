import { NextResponse, type NextRequest } from "next/server";

import { hasSessionCookie } from "@os-playground/kernel/auth/cookies";

/**
 * 화면 주소의 낙관적 관문(12단계). 세션 쿠키가 하나도 없으면 그 화면을 그리지 않고 로그인으로 보낸다(`?next=` 에 돌아올 곳).
 *
 * ⚠ **쿠키가 있는지만 본다.** 서명 · 끝남 · 소속은 셸의 관문(`(app)/_components/Gate.tsx`)과 창구마다의 관문이 다시 본다. 프록시가 장부를
 *    읽으면 미리 읽기(prefetch)마다 DB 를 두드린다.
 * ⚠ **창구(`/api/**`)는 지나지 않는다.** 창구는 스스로 401 · 403 으로 답하고, 프록시가 몸을 메모리에 담는 일(첨부 올리기)을 피한다
 *    (`next.config.ts` 의 rewrites 주석). 로그인 · `/no-access` · 초대 링크(`/invite/…`, 로그인 전에 열린다) · 샌드박스 · 드라이브 미리 보기 틀(`/drive-preview`, 데이터가 없다) · CIMD · 정적 파일도 지나지 않는다.
 * ⚠ 앱 화면의 출처(`<이름>.sandbox.localhost`)로 온 요청은 건드리지 않는다. 그 출처의 주소는 rewrites 가 샌드박스 프록시로 돌린다.
 */
const SANDBOX_TEMPLATE = (process.env.WIDGET_SANDBOX_ORIGIN ?? "") === "" ? "http://{label}.sandbox.localhost:{port}" : (process.env.WIDGET_SANDBOX_ORIGIN ?? "");
const SANDBOX_HOST = SANDBOX_TEMPLATE.replace(/^[a-z]+:\/\//, "").replace(/[:/].*$/, "").replace(/^\{label\}\./, "");

export function proxy(request: NextRequest): NextResponse
{
    const host = request.nextUrl.hostname;

    if (host.endsWith(`.${SANDBOX_HOST}`) || hasSessionCookie(request.cookies.getAll().map((cookie) => cookie.name)))
    {
        return NextResponse.next();
    }

    const login = new URL("/login", request.url);

    login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);

    return NextResponse.redirect(login);
}

export const config = {
    matcher: ["/((?!api/|_next/|sandbox|oauth/|connector-logos/|login|no-access|invite/|drive-preview|favicon\\.ico).*)"],
};
