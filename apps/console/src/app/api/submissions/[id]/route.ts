import { connection } from "next/server";

import { isReviewer, myPublisher, submissionView } from "@os-playground/kernel";

import { asPerson } from "../../_lib/kernel";

/**
 * 제출 하나(7c-3). 심사자와 그 버전을 낸 개발자만 보고, 리뷰 계정은 심사자에게만 풀어 준다. 호출한 사람이 무엇을 할 수 있는지(`role`)를 함께 준다.
 */
type Params = { params: Promise<{ id: string }> };

export const GET = asPerson(async (_request, { params }: Params, kernel): Promise<Response> =>
{
    await connection();

    const view = await submissionView((await params).id, kernel);

    if (view === undefined)
    {
        return Response.json({ error: "제출을 찾지 못했어요." }, { status: 404 });
    }

    const publisher = await myPublisher(kernel);

    return Response.json({ ...view, role: { reviewer: isReviewer(kernel), owner: publisher?.id === view.submission.publisherId } });
});
