import { revokeBrowserLink } from "@os-playground/kernel";

import { asSignedIn } from "../../_lib/kernel";

/** 잇기 열쇠 거두기(2026-11-09). 그 사람의 열쇠가 아니거나 이미 거뒀으면 404 이다. 거둔 열쇠의 확장은 다음 요청부터 401 이다 */
export const DELETE = asSignedIn(async (_request, { params }: { params: Promise<{ id: string }> }, { env, person }): Promise<Response> =>
{
    const { id } = await params;

    return (await revokeBrowserLink(person.userId, id, env.store)) === "revoked"
        ? new Response(null, { status: 204 })
        : Response.json({ error: "이미 연결을 끊었거나 없는 브라우저예요. 새로고침해 주세요." }, { status: 404 });
});
