import { acceptInvitation, acceptRefusal, orgCookie } from "@os-playground/kernel";

import { asSignedIn, withCookies } from "../../../_lib/kernel";
import { REFUSAL_STATUS } from "../../../_lib/invitations";

/**
 * 초대 받기(12c). 초대받은 이메일로 들어온 사람이면 그 조직의 구성원이 되고, 조직 쿠키를 실어 그 조직으로 옮긴다.
 *
 * ⚠ 아직 어느 조직의 구성원도 아닌 사람이 받으므로 세션만 본다(`asSignedIn`). 받지 못하면 403(다른 이메일) · 404(없음) · 410(취소 · 만료 · 이미 씀)이다.
 */
type Params = { params: Promise<{ token: string }> };

export const POST = asSignedIn(async (_request, { params }: Params, { env, person }): Promise<Response> =>
{
    const accepted = await acceptInvitation(env, person, (await params).token);

    return accepted.kind === "refused"
        ? Response.json({ error: acceptRefusal(accepted.verdict) }, { status: REFUSAL_STATUS[accepted.verdict] })
        : withCookies({ id: accepted.tenantId }, [orgCookie(accepted.tenantId)]);
});
