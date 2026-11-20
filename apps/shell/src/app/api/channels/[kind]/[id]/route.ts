import { connection } from "next/server";

import { channelFeed, channelStanding, postToChannel } from "@os-playground/kernel";

import { readMessage, toOutgoing } from "@/lib/messageBody";

import { channelScopeOf as scopeOf } from "../../../_lib/channels";
import { asPerson } from "../../../_lib/kernel";

/**
 * 채널 하나(`/api/channels/team/<팀>` · `/api/channels/project/<프로젝트>`). 본문의 메시지와 메시지마다의 스레드를 읽고, 본문에 말을 남긴다.
 * 읽기는 호출한 사람의 처지(공개 여부 `visibility` · 구성원인지 `member` · 들어올 수 있는지 `canJoin`)를 함께 준다(12b).
 *
 * ⚠ 말을 남기면 받는 이(호출한 에이전트 · 코디네이터)가 그 메시지 아래 스레드의 세션으로 받는다. 누가 받는지는 커널이 선택한다.
 * ⚠ 없는 채널과 볼 수 없는 비공개 채널은 404 다(12b). 구성원이 아니면 말을 남기지 못해 403 과 `reason: "not-member"` 다. 공개 팀 채널이면
 *    `POST …/join` 으로 들어온다. 다른 사람이 만든 프로젝트의 채널은 들어오는 길 없이 보기만 해서 403 과 `reason: "view-only"` 다(2026-11-18 · 2026-11-19).
 */
const MISSING = { error: "채널이 없어요." };

export const GET = asPerson(async (_request, { params }: { params: Promise<{ kind: string; id: string }> }, kernel): Promise<Response> =>
{
    await connection();

    const { kind, id } = await params;
    const scope = scopeOf(kind, id);
    const [feed, standing] = scope === undefined ? [undefined, undefined] : await Promise.all([channelFeed(scope, kernel), channelStanding(scope, kernel)]);

    return feed === undefined || standing === undefined ? Response.json(MISSING, { status: 404 }) : Response.json({ ...feed, ...standing });
});

export const POST = asPerson(async (request, { params }: { params: Promise<{ kind: string; id: string }> }, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = scopeOf(kind, id);
    const body = await readMessage(request);

    if (scope === undefined)
    {
        return Response.json(MISSING, { status: 404 });
    }

    const posted = body === undefined ? { kind: "invalid" as const } : await postToChannel(scope, toOutgoing(body), kernel);

    switch (posted.kind)
    {
        case "posted":
            return Response.json(posted, { status: 201 });
        case "missing":
            return Response.json(MISSING, { status: 404 });
        case "not-member":
            return Response.json({ error: "채널에 참여하면 에이전트를 멘션할 수 있어요.", reason: "not-member" }, { status: 403 });
        case "view-only":
            return Response.json({ error: "프로젝트를 만든 사람만 메시지를 보낼 수 있어요.", reason: "view-only" }, { status: 403 });
        case "invalid":
            return Response.json({ error: "보낼 메시지를 적어 주세요." }, { status: 400 });
    }
});
