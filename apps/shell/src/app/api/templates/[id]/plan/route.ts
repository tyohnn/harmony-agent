import { previewInjection } from "@os-playground/kernel";

import { invalid, NO_TEMPLATE, NOT_MEMBER, peopleIn, planView, readInjection } from "../../../_lib/templates";
import { asPerson } from "../../../_lib/kernel";

/**
 * 넣기 전의 계획. 넣기 마법사가 걸음을 넘길 때마다 호출하고, 마지막 걸음이 무엇이 생기는지를 그린다. 아무것도 만들지 않는다.
 *
 * ⚠ 계획이 서지 않으면 고칠 곳을 422 로 돌려준다. 채울 칸의 문제는 도메인의 `renderTemplate` 이 준 것 그대로다.
 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const read = await readInjection(request, (await params).id, kernel);

    if (read.kind === "bad")
    {
        return read.response;
    }

    const preview = await previewInjection(read.request, kernel);

    switch (preview.kind)
    {
        case "planned":
            return Response.json(planView(preview, await peopleIn(kernel, read.request.tenantId)));
        case "invalid":
            return invalid(preview.issues);
        case "unknown_template":
            return Response.json(NO_TEMPLATE, { status: 404 });
        case "not_member":
            return Response.json(NOT_MEMBER, { status: 403 });
    }
});
