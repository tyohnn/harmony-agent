import { NextResponse, type NextRequest } from "next/server";
import { Option, Schema } from "effect";

import { authKind, crossSiteLogin, kernelEnv, ORG_COOKIE, signIn } from "@os-playground/kernel";

import { supabaseConfig, supabaseOn, type CookieToSet } from "@/lib/supabase";

import { withCookies } from "../../_lib/kernel";

/**
 * 이메일과 비밀번호로 들어간다. 로컬 어댑터면 서명한 세션 쿠키를, Supabase 어댑터면 Supabase Auth 가 준 세션 쿠키(`sb-<ref>-auth-token`)를
 * 싣는다. 어느 쪽이든 조직 쿠키를 삭제한다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 들어갔다 |
 * | 400 | 이메일이나 비밀번호가 비었다 |
 * | 401 | 이메일이나 비밀번호가 맞지 않는다. 어느 쪽인지 밝히지 않는다 |
 * | 403 | 다른 사이트에서 왔거나 본문이 JSON 이 아니다(로그인 CSRF) |
 * | 501 | 관문이 닫혔거나 Supabase 의 공개 키(`SUPABASE_PUBLISHABLE_KEY`)가 없다 |
 *
 * ⚠ **Supabase 의 세션은 이 창구가 연다**(scaffold 의 `signInWithPassword` 액션을 옮겼다). 브라우저에 Supabase 클라이언트를 두지 않고,
 *    끝난 접근 토큰은 프록시가 새로 고친다(`src/proxy.ts`).
 * ⚠ 이 창구는 관문을 지나지 않고 아무 DB 도 만지지 않는다. 들어온 사람이 누구이고 어느 조직인지는 다음 요청에서 관문이 정한다.
 */
const Body = Schema.Struct({ email: Schema.String, password: Schema.String });

const REJECTED = { error: "이메일이나 비밀번호가 맞지 않아요." } as const;
const UNSUPPORTED = { error: "이 창은 이메일과 비밀번호로 들어가지 않아요." } as const;

const supabaseSignIn = async (request: NextRequest, email: string, password: string): Promise<Response> =>
{
    const config = supabaseConfig();

    if (config === undefined)
    {
        console.error("[shell] Supabase 로그인에 SUPABASE_URL 과 SUPABASE_PUBLISHABLE_KEY 가 필요해요.");

        return Response.json(UNSUPPORTED, { status: 501 });
    }

    const written: Array<CookieToSet> = [];
    const client = supabaseOn(config, () => request.cookies.getAll(), (cookies) => written.push(...cookies));
    const { error } = await client.auth.signInWithPassword({ email, password });

    if (error !== null)
    {
        return Response.json(REJECTED, { status: 401 });
    }

    const response = NextResponse.json({ ok: true });

    for (const cookie of written)
    {
        response.cookies.set(cookie.name, cookie.value, cookie.options);
    }
    response.cookies.set(ORG_COOKIE, "", { path: "/", maxAge: 0, httpOnly: true, sameSite: "lax", secure: config.secure });

    return response;
};

export async function POST(request: NextRequest): Promise<Response>
{
    // ⚠ 다른 사이트의 폼이 공격자의 계정을 피해자의 창에 심지 못하게 한다(로그인 CSRF, `crossSiteLogin`)
    if (crossSiteLogin(request) !== undefined)
    {
        return Response.json({ error: "로그인 페이지를 다시 열고 로그인해 주세요." }, { status: 403 });
    }

    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.email.trim() === "" || body.value.password === "")
    {
        return Response.json({ error: "이메일과 비밀번호를 적어 주세요." }, { status: 400 });
    }

    if (authKind(kernelEnv()) === "supabase")
    {
        return supabaseSignIn(request, body.value.email.trim(), body.value.password);
    }

    const result = await signIn(body.value.email, body.value.password, kernelEnv(), new Date());

    switch (result.kind)
    {
        case "signed-in":
            return withCookies({ ok: true }, result.cookies);
        case "rejected":
            return Response.json(REJECTED, { status: 401 });
        case "unsupported":
            return Response.json(UNSUPPORTED, { status: 501 });
    }
}
