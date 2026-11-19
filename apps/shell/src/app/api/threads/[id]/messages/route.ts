import { replyInThread } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { asPerson } from "../../../_lib/kernel";

/**
 * 채널 스레드에 답한다. 주소의 번호는 스레드의 뿌리 메시지다. 호출한 에이전트의 세션을 잇거나 새로 열고, 아무도 호출하지 않으면
 * 그 스레드에서 마지막으로 호출한 세션을 잇는다.
 *
 * ⚠ 받는 이가 없는 스레드(팀 코디네이터가 없는 팀 채널에서 아무도 멘션하지 않은 메시지)에 아무도 호출하지 않고 답하면 409 다.
 * ⚠ 그 채널의 구성원이 아니면 403 과 `reason: "not-member"` 다(12b). 다른 사람이 만든 프로젝트의 스레드면 403 과 `reason: "view-only"` 다(2026-11-18).
 */
export const POST = asPerson(async (request, { params }: { params: Promise<{ id: string }> }, kernel): Promise<Response> =>
{
    const body = await readMessage(request);
    const replied = body === undefined ? { kind: "invalid" as const } : await replyInThread((await params).id, toOutgoing(body), kernel);

    switch (replied.kind)
    {
        case "continued":
        case "started":
            return Response.json(replied, { status: 201 });
        case "nobody":
            return Response.json({ error: "받을 에이전트가 없어요. @로 에이전트를 멘션해 주세요." }, { status: 409 });
        case "missing":
            return Response.json({ error: "스레드가 없어요." }, { status: 404 });
        case "not-member":
            return Response.json({ error: "채널에 참여하면 답할 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 답할 수 있어요.", reason: "view-only" }, { status: 403 });
        case "invalid":
            return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }
});
