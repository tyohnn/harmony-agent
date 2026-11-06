import { importReviewCases } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/** 가장 최근 제출의 테스트 케이스를 평가 세트에 담는다. 이미 있는 말은 건너뛰고 담은 수(`added`)를 준다 */
type Params = { params: Promise<{ appId: string }> };

export const POST = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    const added = await importReviewCases((await params).appId, kernel);

    return added === undefined ? Response.json({ error: "내 앱에서 찾지 못했어요." }, { status: 404 }) : Response.json({ added });
});
