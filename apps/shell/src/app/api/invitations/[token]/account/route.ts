import { Option, Schema } from "effect";

import { acceptRefusal, crossSiteLogin, kernelEnv, signUpForInvitation } from "@os-playground/kernel";

import { REFUSAL_STATUS } from "../../../_lib/invitations";
import { withCookies } from "../../../_lib/kernel";

/**
 * 초대 링크에서 계정을 만들고 참여하기(12c, 로컬 어댑터만). 초대받은 이메일로 계정을 세우고 세션 쿠키와 조직 쿠키를 함께 담는다.
 *
 * ⚠ 이메일은 몸으로 받지 않는다. 초대받은 이메일 그대로 세운다. 그 이메일의 계정이 있으면 409 로 로그인하게 하고, Supabase 어댑터면 501 이다.
 * ⚠ 세션 쿠키 없이 들어오는 창구다. 토큰이 기다리는 초대를 가리킬 때만 계정을 세운다.
 * ⚠ 세션 쿠키를 담으므로 로그인과 같이 다른 사이트에서 온 요청을 거절한다(`crossSiteLogin`). 공격자가 제 초대로 피해자의 셸에 세션을 심지 못한다.
 */
const Body = Schema.Struct({ name: Schema.String, password: Schema.String });

type Params = { params: Promise<{ token: string }> };

export async function POST(request: Request, { params }: Params): Promise<Response>
{
    if (crossSiteLogin(request) !== undefined)
    {
        return Response.json({ error: "초대 링크를 다시 열고 계정을 만들어 주세요." }, { status: 403 });
    }

    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "이름과 비밀번호를 적어 주세요." }, { status: 400 });
    }

    const joined = await signUpForInvitation((await params).token, body.value, kernelEnv(), new Date());

    switch (joined.kind)
    {
        case "joined":
            return withCookies({ id: joined.tenantId }, joined.cookies, 201);
        case "unsupported":
            return Response.json({ error: "여기서는 계정을 만들 수 없어요. 로그인한 뒤 링크를 다시 열어 주세요." }, { status: 501 });
        case "exists":
            return Response.json({ error: "이 이메일의 계정이 이미 있어요. 로그인한 뒤 참여해 주세요." }, { status: 409 });
        case "invalid":
            return Response.json({ error: joined.error }, { status: 400 });
        case "refused":
            return Response.json({ error: acceptRefusal(joined.verdict) }, { status: REFUSAL_STATUS[joined.verdict] });
    }
}
