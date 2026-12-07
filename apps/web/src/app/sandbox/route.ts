import { connection } from "next/server";

import { openSandbox } from "@os-playground/kernel";

import { sandboxDocument } from "@/lib/sandboxProxy";

/**
 * 앱 화면의 샌드박스 프록시. 화면의 출처(`<이름>.sandbox.localhost`)로만 열린다. 그 출처의 다른 주소는 `next.config.ts` 의 rewrites 가 이 라우트로 실행한다.
 *
 * ⚠ **CSP 는 서버가 서명한 토큰의 것만 건다.** 주소의 토큰을 열지 못하거나 요청의 Host 가 토큰의 이름이 아니면 404 다.
 * ⚠ `frame-ancestors` 는 화면 프레임을 읽은 창의 출처 하나다. 다른 사이트가 이 프록시를 띄워 앱의 출처에서 HTML 을 실행하지 못한다.
 * ⚠ 안쪽 문서는 이 응답의 CSP 를 물려받는다. 그래서 화면의 CSP 는 HTTP 머리로 걸리고 화면이 고치지 못한다(명세의 WARNING).
 */
export async function GET(request: Request): Promise<Response>
{
    await connection();

    const opened = openSandbox(new URL(request.url).searchParams.get("t") ?? "", request.headers.get("host") ?? "");

    if (opened === undefined)
    {
        return new Response(null, { status: 404 });
    }

    return new Response(sandboxDocument(opened.parent, opened.allow), {
        headers: {
            "content-type": "text/html; charset=utf-8",
            "content-security-policy": `${opened.csp}; frame-ancestors ${opened.parent}`,
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
        },
    });
}
