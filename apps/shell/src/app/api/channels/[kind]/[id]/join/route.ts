import { joinChannel } from "@os-playground/kernel";

import { channelScopeOf } from "../../../../_lib/channels";
import { asPerson } from "../../../../_lib/kernel";

/**
 * 공개 채널에 들어온다(12b). 팀 채널이면 팀원이, 프로젝트 채널이면 그 프로젝트에 초대받은 이가 된다. 이미 구성원이면 그대로 200 이다.
 *
 * ⚠ 비공개 채널은 들어오는 길이 없어 403 이다. 구성원이 팀 설정이나 프로젝트의 사람에서 더한다. 없거나 볼 수 없는 채널은 404 다.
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
            return Response.json({ error: "비공개 채널은 구성원이 더해 줘야 들어올 수 있어요." }, { status: 403 });
        case "missing":
            return Response.json({ error: "채널이 없어요." }, { status: 404 });
    }
});
