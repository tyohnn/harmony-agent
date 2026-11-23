import { publishAgent } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 내 에이전트 정의를 조직에 공유한다(2026-11-23). 처음이면 「조직에 공유」, 게시본이 있으면 지금 버전을 「새 버전 공유」로 더한다.
 * 게시본은 그 버전의 설정을 복사해 고정하고, 같은 조직의 사람이 사본 없이 그대로 고용한다(커널의 `publishAgent`).
 *
 * ⚠ 남의 정의 · 하모니 · 없는 정의는 404, 보관한 정의와 이미 공유 중인 버전은 409 다.
 */
type Params = { params: Promise<{ id: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const published = await publishAgent((await params).id, kernel);

    switch (published)
    {
        case "missing":
            return Response.json({ error: "에이전트 정의가 없어요." }, { status: 404 });
        case "archived":
            return Response.json({ error: "보관한 에이전트는 공유할 수 없어요." }, { status: 409 });
        case "current":
            return Response.json({ error: "이 버전은 이미 공유했어요." }, { status: 409 });
        default:
            return Response.json(published, { status: 201 });
    }
});
