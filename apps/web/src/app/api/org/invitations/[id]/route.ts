import { revokeInvitation } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/** 초대 취소(12c). 소유자만 하고(403), 없거나 이미 받은 초대는 404 다 */
type Params = { params: Promise<{ id: string }> };

export const DELETE = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    switch (await revokeInvitation(kernel, (await params).id))
    {
        case "not-owner":
            return Response.json({ error: "조직의 소유자만 초대를 취소할 수 있어요." }, { status: 403 });
        case "not-found":
            return Response.json({ error: "초대를 찾지 못했어요." }, { status: 404 });
        case "revoked":
            return Response.json({ ok: true });
    }
});
