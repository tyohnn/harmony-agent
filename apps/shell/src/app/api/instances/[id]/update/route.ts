import { updateHiredInstance } from "@os-playground/kernel";

import { instanceRow } from "../../../_lib/instanceRow";
import { asPerson } from "../../../_lib/kernel";

/**
 * 공유받아 고용한 에이전트를 공유 중인 새 버전으로 옮긴다(「업데이트」, 2026-11-23). 이미 열린 대화는 연 때의 버전 그대로다.
 *
 * ⚠ 남이 고용한 에이전트 · 공유받아 고용하지 않은 에이전트는 404, 이미 새 버전이거나 보관했으면 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const updated = await updateHiredInstance((await params).id, kernel);

    switch (updated)
    {
        case undefined:
            return Response.json({ error: "고용한 에이전트가 없어요." }, { status: 404 });
        case "current":
            return Response.json({ error: "이미 새 버전이에요." }, { status: 409 });
        case "archived":
            return Response.json({ error: "보관한 에이전트는 업데이트할 수 없어요." }, { status: 409 });
        default:
            return Response.json(instanceRow(updated));
    }
});
