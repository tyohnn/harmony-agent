import { joinChannel } from "@os-playground/kernel";

import { channelScopeOf } from "../../../../_lib/channels";
import { asPerson } from "../../../../_lib/kernel";
import { viewOnlyResponse } from "../../../../_lib/viewOnly";

/**
 * 공개 팀 채널에 들어와 팀원이 된다(12b). 이미 구성원이면 그대로 200 이다.
 *
 * ⚠ 비공개 채널은 들어오는 길이 없어 403 이다. 구성원이 팀 설정에서 더한다. 없거나 볼 수 없는 채널은 404 다.
 * ⚠ 프로젝트 채널도 들어오는 길이 없어 403 · `reason: "view-only"` 다(2026-11-19). 프로젝트는 만든 사람 하나의 것이고 다른 조직원은 공개 프로젝트를 보기만 한다.
 */
export const POST = asPerson(async (_request, { params }: { params: Promise<{ kind: string; id: string }> }, kernel): Promise<Response> =>
{
    const { kind, id } = await params;
    const scope = channelScopeOf(kind, id);
    const joined = scope === undefined ? { kind: "missing" as const } : await joinChannel(scope, kernel);

    switch (joined.kind)
    {
        case "joined":
            return Response.json(joined.standing);
        case "closed":
            return scope?.kind === "project" ? viewOnlyResponse("들어올") : Response.json({ error: "비공개 채널은 멤버가 초대하면 들어올 수 있어요." }, { status: 403 });
        case "missing":
            return Response.json({ error: "채널이 없어요." }, { status: 404 });
    }
});
