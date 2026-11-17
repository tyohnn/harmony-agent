import { Option, Schema } from "effect";

import { submitVersion } from "@os-playground/kernel";

import { asPerson } from "../../../../_lib/kernel";

/**
 * 버전 하나를 낸다(7c-3). 리뷰 정보는 커널이 버전(ZIP)의 케이스와 리뷰 초안으로 짓고, 본문은 리뷰 계정(`account`, 선택)뿐이다.
 *
 * ⚠ 검사에 걸리면 422 와 검사마다의 결과(`checks`)를 준다. 리뷰 계정은 답에 담지 않는다.
 */
type Params = { params: Promise<{ id: string }> };

const Body = Schema.Struct({ account: Schema.optionalKey(Schema.String) });

export const POST = asPerson(async (request, { params }: Params, kernel): Promise<Response> =>
{
    const body = Schema.decodeUnknownOption(Body)(await request.json().catch(() => null));

    if (Option.isNone(body))
    {
        return Response.json({ error: "리뷰 계정을 읽지 못했어요. 다시 적어 주세요." }, { status: 400 });
    }

    const submitted = await submitVersion((await params).id, body.value.account === undefined ? {} : { account: body.value.account }, kernel);

    if (!submitted.ok)
    {
        return Response.json({ error: submitted.reason, ...(submitted.checks === undefined ? {} : { checks: submitted.checks }) }, { status: submitted.status });
    }

    const { sealedAccount: _sealed, ...visible } = submitted.submission;

    return Response.json(visible, { status: 201 });
});
