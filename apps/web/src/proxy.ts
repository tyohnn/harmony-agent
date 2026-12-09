import { NextResponse, type NextRequest } from "next/server";

import { hasSessionCookie, isSupabaseSessionCookie } from "@os-playground/kernel/auth/cookies";

import { isPrefetch, LAST_PROJECT_COOKIE, LAST_PROJECT_MAX_AGE, projectOfPath } from "@/lib/lastProject";
import { supabaseConfig, supabaseOn } from "@/lib/supabase";

/**
 * 화면 주소의 낙관적 관문(12단계). 세션 쿠키가 하나도 없으면 그 화면을 그리지 않고 로그인으로 보낸다(`?next=` 에 돌아올 곳).
 *
 * ⚠ **쿠키가 있는지만 본다.** 서명 · 끝남 · 소속은 셸의 관문(`(app)/_components/Gate.tsx`)과 창구마다의 관문이 다시 본다. 프록시가 DB 를
 *    읽으면 미리 읽기(prefetch)마다 DB 를 두드린다.
 * ⚠ **창구(`/api/**`)는 지나지 않는다.** 창구는 스스로 401 · 403 으로 답하고, 프록시가 몸을 메모리에 담는 일(첨부 업로드)을 피한다
 * ⚠ **Workflow 의 단계 창구(`/.well-known/workflow/**`)도 지나지 않는다.** 프록시가 그 요청의 몸을 먼저 읽으면 실행기가 몸을 읽지 못해 단계가 실행되지 않는다
 *    (`next.config.ts` 의 rewrites 주석). 로그인 · `/no-access` · 온보딩(`/welcome`) · 초대 링크(`/invite/…`, 로그인 전에 열린다) · 공개 링크로 연 공유 화면(`/p/…`, 3b) · 샌드박스 · 드라이브 미리 보기 프레임(`/drive-preview`, 데이터가 없다) · 개발자 문서(`/docs`, 로그인 없이 읽는 정적 쪽) · CIMD · 정적 파일도 지나지 않는다.
 * ⚠ **Supabase 의 세션 쿠키가 있으면 끝난 접근 토큰을 새로 고친다**(scaffold 의 `middleware.ts` 를 옮겼다). 새로 고친 쿠키는 요청과 응답에
 *    함께 적어 그 화면의 관문이 새 토큰을 읽는다. ⚠ 응답을 새로 만들지 않는다. 만들면 새로 고친 쿠키가 사라진다.
 *    누구인지는 여기서 정하지 않고 관문이 JWKS 로 확인한다. 창구(`/api/**`)는 지나지 않으므로, 오래 열어 둔 화면은 다음 화면 이동에서 새로 고친다.
 * ⚠ **프로젝트 화면으로 오는 이동이면 마지막에 연 프로젝트의 쿠키를 적는다**(2026-11-20, `lib/lastProject.ts`). 「홈」이 그 프로젝트로 간다. 미리 읽기는 적지 않는다.
 * ⚠ 앱 화면의 출처(`<이름>.sandbox.localhost`)로 온 요청은 건드리지 않는다. 그 출처의 주소는 rewrites 가 샌드박스 프록시로 실행한다.
 * ⚠ **matcher 의 지나지 않는 항목은 경계까지 적는다.** 화면 하나는 `이름(?:/|$|\.rsc$|\.segments/.+\.segment\.rsc$)`, 하위 주소만 여는 것은
 *    `이름/` 이다. 맨 이름(`login`)만 적으면 `/login-history` 같은 다른 주소도 로그인 없이 열린다. `.rsc` · `.segments/….segment.rsc` 는 Next 가
 *    matcher 뒤에 붙여 같은 화면으로 보는 전송 꼴이라, 빼면 그 꼴만 관문에 걸린다. Next 는 이 값을 빌드에서 그대로 읽으므로 상수로 묶지 못한다.
 *    항목을 더하면 `proxy.test.ts` 의 표에도 그 주소와 비슷한 이름을 더한다.
 */
const SANDBOX_TEMPLATE = (process.env.WIDGET_SANDBOX_ORIGIN ?? "") === "" ? "http://{label}.sandbox.localhost:{port}" : (process.env.WIDGET_SANDBOX_ORIGIN ?? "");
const SANDBOX_HOST = SANDBOX_TEMPLATE.replace(/^[a-z]+:\/\//, "").replace(/[:/].*$/, "").replace(/^\{label\}\./, "");

const refreshed = async (request: NextRequest): Promise<NextResponse> =>
{
    const response = NextResponse.next({ request });
    const config = supabaseConfig();

    if (config === undefined || !request.cookies.getAll().some((cookie) => isSupabaseSessionCookie(cookie.name)))
    {
        return response;
    }

    const client = supabaseOn(config, () => request.cookies.getAll(), (cookies) =>
    {
        for (const cookie of cookies)
        {
            request.cookies.set(cookie.name, cookie.value);
            response.cookies.set(cookie.name, cookie.value, cookie.options);
        }
    });

    // ⚠ 새로 고치는 데만 쓴다. 답(사람)은 믿지 않고 버린다. 실패해도 화면은 관문이 로그인으로 보낸다
    await client.auth.getClaims().catch((error: unknown) =>
    {
        console.error("[shell] Supabase 의 세션을 새로 고치지 못했어요", error);
    });

    return response;
};

export async function proxy(request: NextRequest): Promise<NextResponse>
{
    const host = request.nextUrl.hostname;

    if (host.endsWith(`.${SANDBOX_HOST}`))
    {
        return NextResponse.next();
    }

    if (hasSessionCookie(request.cookies.getAll().map((cookie) => cookie.name)))
    {
        const response = await refreshed(request);
        const project = projectOfPath(request.nextUrl.pathname);

        if (project !== undefined && !isPrefetch((name) => request.headers.get(name)))
        {
            response.cookies.set(LAST_PROJECT_COOKIE, project, { httpOnly: true, sameSite: "lax", path: "/", maxAge: LAST_PROJECT_MAX_AGE });
        }

        return response;
    }

    const login = new URL("/login", request.url);

    login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);

    return NextResponse.redirect(login);
}

export const config = {
    matcher: ["/((?!api/|_next/|\\.well-known/workflow/|sandbox(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|oauth/|connector-logos/|login(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|no-access(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|welcome(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|invite/|p/|drive-preview(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|docs(?:/|$|\\.rsc$|\\.segments/.+\\.segment\\.rsc$)|favicon\\.ico).*)"],
};
