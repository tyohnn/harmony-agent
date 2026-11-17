import { Option, Schema } from "effect";

import { crossSiteLogin, kernelEnv, signIn } from "@os-playground/kernel";

import { withCookies } from "../../_lib/kernel";

/**
 * 이메일과 비밀번호로 들어간다(로컬 어댑터). 들어가면 서명한 세션 쿠키를 담고 조직 쿠키를 삭제한다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 들어갔다 |
 * | 400 | 이메일이나 비밀번호가 비었다 |
 * | 401 | 이메일이나 비밀번호가 맞지 않는다. 어느 쪽인지 밝히지 않는다 |
 * | 403 | 다른 사이트에서 왔거나 본문이 JSON 이 아니다(로그인 CSRF) |
 * | 501 | Supabase 어댑터다. 로그인은 브라우저의 Supabase 클라이언트가 한다 |
 */
const Body = Schema.Struct({ email: Schema.String, password: Schema.String });

export async function POST(request: Request): Promise<Response>
{
    // ⚠ 다른 사이트의 폼이 공격자의 계정을 피해자의 셸에 심지 못하게 한다(로그인 CSRF, `crossSiteLogin`)
    if (crossSiteLogin(request) !== undefined)
    {
        return Response.json({ error: "로그인 페이지를 다시 열고 로그인해 주세요." }, { status: 403 });
    }

    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body) || body.value.email.trim() === "" || body.value.password === "")
    {
        return Response.json({ error: "이메일과 비밀번호를 적어 주세요." }, { status: 400 });
    }

    const result = await signIn(body.value.email, body.value.password, kernelEnv(), new Date());

    switch (result.kind)
    {
        case "signed-in":
            return withCookies({ ok: true }, result.cookies);
        case "rejected":
            return Response.json({ error: "이메일이나 비밀번호가 맞지 않아요." }, { status: 401 });
        case "unsupported":
            return Response.json({ error: "이 앱은 이메일과 비밀번호로 들어가지 않아요." }, { status: 501 });
    }
}
