import { completeThread } from "@os-playground/kernel";

import { asPerson } from "../../../_lib/kernel";

/**
 * 사람이 스레드 칸에서 「완료」를 눌러 스레드를 끝낸다(10c-5). 주소의 번호는 스레드의 뿌리 메시지다. 끝나면 커널이 그날 일지에 한 줄을 쓰고 그 채널의
 * 팀 코디네이터 · 코디네이터에게 그 스레드의 마지막 답을 알린다. 끝난 스레드에 다시 답하면 다시 열린다.
 *
 * | 답 | 뜻 |
 * |---|---|
 * | 200 | 끝냈다. `{ at, result }` |
 * | 403 | 그 채널의 구성원이 아니다(`reason: "not-member"`, 12b). 다른 사람이 만든 프로젝트의 스레드다(`reason: "view-only"`, 2026-11-18) |
 * | 404 | 없는 스레드이거나 볼 수 없는 채널이다 |
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const completed = await completeThread((await params).id, kernel);

    switch (completed.kind)
    {
        case "completed":
            return Response.json({ at: completed.record.closure.at, result: completed.record.closure.result });
        case "not-member":
            return Response.json({ error: "채널에 참여하면 스레드를 완료할 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 스레드를 완료할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "missing":
        case "invalid":
            return Response.json({ error: "스레드가 없어요." }, { status: 404 });
    }
});
