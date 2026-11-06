import { Option, Schema } from "effect";

import { submitVersion } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 판 하나를 낸다(7c-3). 본문은 리뷰 정보(`review`: 성공 5 · 실패 3 테스트 케이스 · 영상 · 릴리스 노트)와 리뷰 계정(`account`, 선택)이다.
 *
 * ⚠ 검사에 걸리면 422 와 검사마다의 결과(`checks`)를 준다. 리뷰 계정은 답에 싣지 않는다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ review: Schema.Unknown, account: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "리뷰 정보를 적어 주세요." }, { status: 400 });
    }

    const submitted = await submitVersion((await params).id, { review: body.value.review, ...(body.value.account === undefined ? {} : { account: body.value.account }) }, kernel);

    if (!submitted.ok)
    {
        return Response.json({ error: submitted.reason, ...(submitted.checks === undefined ? {} : { checks: submitted.checks }) }, { status: submitted.status });
    }

    const { sealedAccount: _sealed, ...visible } = submitted.submission;

    return Response.json(visible, { status: 201 });
});
