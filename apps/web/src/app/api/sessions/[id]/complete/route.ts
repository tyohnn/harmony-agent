import { completeSession } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 사람이 세션의 「완료하기」를 눌러 프로젝트의 일하는 세션을 끝낸다(2026-12-09). 끝낸 이는 그 사람이고 결과는 빈다. 뿌리 메시지 아래 선 세션은 아직
 * 뿌리째 끝내 코디네이터에게 알린다(커널의 `completeSession`). 끝난 세션에 사람이 다시 말하면 다시 열린다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 끝냈다. `{ at, result }` |
 * | 403 | 그 채널의 구성원이 아니다(`reason: "not-member"`). 다른 사람이 만든 프로젝트의 세션이다(`reason: "view-only"`) |
 * | 404 | 없는 세션이거나 볼 수 없거나 프로젝트의 일하는 세션이 아니다 |
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const completed = await completeSession((await params).id, kernel);

    switch (completed.kind)
    {
        case "completed":
            return Response.json({ at: completed.closure.at, result: completed.closure.result });
        case "not-member":
            return Response.json({ error: "채널에 참여하면 세션을 완료할 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 세션을 완료할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "missing":
        case "invalid":
            return Response.json({ error: "세션이 없어요." }, { status: 404 });
    }
});
