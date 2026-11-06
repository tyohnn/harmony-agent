import { connection } from "next/server";

import { authKind, invitationPreview, jarOf, kernelEnv, whoIs } from "@os-playground/kernel";

/**
 * 초대 링크를 연 사람이 보는 것(12c). 조직 이름 · 초대받은 이메일 · 상태와, 지금 들어와 있는 사람의 이메일과 이름, 그 자리에서 계정을 만들 수 있는지.
 *
 * ⚠ 로그인하지 않아도 읽는다. 링크(추측할 수 없는 토큰)가 곧 열쇠다. 틀린 토큰은 404 다.
 * ⚠ 계정을 만들 수 있는 것은 로컬 어댑터이고 그 이메일의 계정이 없을 때뿐이다.
 */
type Params = { params: Promise<{ token: string }> };

export async function GET(request: Request, { params }: Params): Promise<Response>
{
    await connection();

    const env = kernelEnv();
    const now = new Date();
    const preview = await invitationPreview(env, (await params).token, now);

    if (preview === undefined)
    {
        return Response.json({ error: "초대를 찾지 못했어요. 링크를 다시 확인해 주세요." }, { status: 404 });
    }

    const person = await whoIs(jarOf(request.headers.get("cookie")), env, now);
    const canSignUp = authKind(env) === "local" && await env.store.findLocalAccount(preview.email) === undefined;

    return Response.json({ ...preview, signedInAs: person === undefined ? null : (person.email ?? ""), signedInName: person?.name ?? null, canSignUp });
}
